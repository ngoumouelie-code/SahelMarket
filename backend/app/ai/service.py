"""Hybrid AI orchestrator: local deterministic parser -> free LLM fallback -> validated preview -> confirmed execution."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
import time
from typing import Any
from uuid import UUID

from fastapi import HTTPException

from ..config import get_settings
from ..schemas import (
    AIConfirmRequest,
    AIInterpretRequest,
    AIProposal,
    AIProposalItem,
    ExpenseCreate,
    SaleCreate,
    SaleItemCreate,
    StockAdjustmentCreate,
    StockEntryCreate,
)
from ..services import operations as op_service
from ..services import products as prod_service
from ..services import reports as report_service
from ..services.common import EXPENSE_CATEGORY_LABELS, ensure_business, to_xaf_int
from ..services.units import format_quantity, validate_quantity_for_unit
from .llm_client import call_configured_llm
from .local_parser import parse_local_message
from .matching import match_product
from .rate_limit import ai_rate_limiter


def _format_xaf(value: int) -> str:
    return f"{value:,}".replace(",", " ") + " XAF"


def _period_label(period: str | None) -> str:
    return {
        "today": "aujourd'hui",
        "week": "cette semaine",
        "month": "ce mois-ci",
    }.get(period or "today", "sur la période")


def _answer_query(
    connection,
    business_id: UUID,
    user_id: str,
    products: list[dict[str, Any]],
    raw: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    """Compute real SQL-backed answers to business questions — zero hallucinated numbers."""
    query_type = raw.get("query_type") or "sales_summary"
    period = raw.get("period") or ("month" if query_type in ("top_products", "price_history", "price_changes") else "today")
    if period not in ("today", "week", "month"):
        period = "today"
    label = _period_label(period)

    if query_type == "sales_summary":
        dash = report_service.get_dashboard(connection, business_id, user_id, period=period)
        answer = (
            f"Ventes {label} : {dash['sales_count']} transaction(s) pour {_format_xaf(dash['revenue'])}, "
            f"marge brute de {_format_xaf(dash['margin'])}, "
            f"dépenses de {_format_xaf(dash['expenses'])} "
            f"(résultat net estimé : {_format_xaf(dash['net_estimated_result'])})."
        )
        return answer, dash

    if query_type == "expenses_summary":
        dash = report_service.get_dashboard(connection, business_id, user_id, period=period)
        if not dash["expenses_by_category"]:
            answer = f"Aucune dépense opérationnelle enregistrée {label}."
        else:
            details = ", ".join(
                f"{item['label']} ({_format_xaf(item['total'])})" for item in dash["expenses_by_category"]
            )
            answer = f"Dépenses {label} : {_format_xaf(dash['expenses'])}. Détail : {details}."
        return answer, {
            "period": period,
            "expenses": dash["expenses"],
            "expenses_by_category": dash["expenses_by_category"],
        }

    if query_type == "top_products":
        top = report_service.get_top_products(connection, business_id, user_id, period=period, limit=5)
        if not top["products"]:
            answer = f"Aucune vente enregistrée {label}."
        else:
            parts = [
                f"{i + 1}. {p['product_name']} ({format_quantity(p['total_quantity'])} {p['unit']}, {_format_xaf(p['total_revenue'])})"
                for i, p in enumerate(top["products"])
            ]
            answer = f"Produits les plus vendus {label} : " + " ; ".join(parts) + "."
        return answer, top

    if query_type == "low_stock":
        low = report_service.get_low_stock_products(connection, business_id, user_id)
        if not low:
            answer = "Aucun produit n'est en alerte de stock faible pour le moment."
        else:
            parts = [
                f"{p['name']} ({format_quantity(p['quantity'])} {p['unit']} restant, seuil {format_quantity(p['low_stock_threshold'])})"
                for p in low[:10]
            ]
            answer = f"{len(low)} produit(s) en stock faible : " + " ; ".join(parts) + "."
        return answer, {"low_stock_count": len(low), "products": low}

    if query_type == "stock_status":
        dash = report_service.get_dashboard(connection, business_id, user_id, period="today")
        low = dash["low_stock_products"]
        if low:
            details = "; ".join(
                f"{p['name']} ({format_quantity(p['quantity'])} {p['unit']} restant)" for p in low[:5]
            )
            answer = (
                f"Votre stock contient {dash['products_count']} produit(s) actif(s). "
                f"{len(low)} sont sous le seuil d'alerte : {details}."
            )
        else:
            answer = f"Votre stock contient {dash['products_count']} produit(s) actif(s) et aucun produit sous le seuil d'alerte."
        return answer, {
            "products_count": dash["products_count"],
            "low_stock_count": len(low),
            "products": low,
        }

    if query_type == "price_history":
        product_name = raw.get("product_name")
        match = match_product(products, product_name=product_name)
        if match.status != "matched" or not match.product:
            return (
                f"Je n'ai pas pu identifier de manière unique le produit « {product_name or ''} » pour afficher l'historique de prix.",
                {"match_status": match.status, "candidates": match.candidates},
            )
        hist = prod_service.get_product_price_history(
            connection, match.product["id"], user_id, price_type="purchase"
        )
        summary = hist["summary"]
        if summary["entries_count"] == 0:
            answer = f"Aucun historique de prix d'achat enregistré pour {hist['product_name']}."
        elif summary["total_change"] is None:
            answer = (
                f"Le prix d'achat actuel de {hist['product_name']} est de "
                f"{_format_xaf(summary['current_price'])} (une seule entrée enregistrée)."
            )
        elif summary["supplier_change"] is not None:
            sign = "+" if summary["supplier_change"] > 0 else ""
            pct = f", soit {sign}{summary['supplier_change_percent']} %" if summary["supplier_change_percent"] is not None else ""
            answer = (
                f"Prix d'achat de {hist['product_name']} : fournisseur passé de "
                f"{_format_xaf(summary['first_supplier_cost'])} à {_format_xaf(summary['last_supplier_cost'])} "
                f"({sign}{_format_xaf(summary['supplier_change'])}{pct}), "
                f"coût moyen en stock actuel : {_format_xaf(summary['current_price'])} "
                f"(min : {_format_xaf(summary['min_price'])}, max : {_format_xaf(summary['max_price'])})."
            )
        else:
            sign = "+" if (summary["total_change"] or 0) > 0 else ""
            pct = f" ({sign}{summary['total_change_percent']} %)" if summary["total_change_percent"] is not None else ""
            answer = (
                f"Prix d'achat de {hist['product_name']} : initial {_format_xaf(summary['first_price'])}, "
                f"actuel {_format_xaf(summary['current_price'])}, "
                f"variation {sign}{_format_xaf(summary['total_change'])}{pct} "
                f"(min : {_format_xaf(summary['min_price'])}, max : {_format_xaf(summary['max_price'])})."
            )
        return answer, hist

    # price_changes
    changes_data = report_service.get_price_changes(
        connection, business_id, user_id, price_type="purchase", period=period, limit=10
    )
    if not changes_data["changes"]:
        answer = f"Aucune variation de prix d'achat enregistrée {label}."
    else:
        parts = []
        for ch in changes_data["changes"][:5]:
            sign = "+" if ch["delta"] > 0 else ""
            pct = f" ({sign}{ch['delta_percent']} %)" if ch["delta_percent"] is not None else ""
            parts.append(
                f"{ch['product_name']} : {_format_xaf(ch['old_price'])} → {_format_xaf(ch['new_price'])}{pct}"
            )
        answer = f"Évolutions des prix d'achat {label} : " + " ; ".join(parts) + "."
    return answer, changes_data


def _build_validated_proposal(raw: dict[str, Any], products: list[dict[str, Any]]) -> AIProposal:
    intent = raw.get("type") or "unknown"
    warnings: list[str] = []

    if intent == "expense":
        raw_amount = raw.get("amount")
        amount = to_xaf_int(raw_amount) if raw_amount is not None else None
        category = raw.get("category") or "other"
        if category not in EXPENSE_CATEGORY_LABELS:
            category = "other"
        if amount is None or amount <= 0:
            warnings.append("Montant manquant ou invalide pour cette dépense.")
        return AIProposal(
            type="expense",
            amount=amount,
            category=category,
            note=raw.get("note"),
            estimated_total=amount,
            warnings=warnings,
            requires_confirmation=True,
        )

    if intent in ("sale", "stock_entry", "stock_adjustment"):
        raw_items = raw.get("items")
        if not raw_items and (raw.get("product_name") or raw.get("product_id")):
            raw_items = [
                {
                    "product_id": raw.get("product_id"),
                    "product_name": raw.get("product_name"),
                    "quantity": raw.get("quantity"),
                    "unit_price": raw.get("unit_price"),
                }
            ]
        raw_items = raw_items or []
        if not raw_items:
            warnings.append("Aucun produit identifié dans le message.")

        proposal_items: list[AIProposalItem] = []
        estimated_total = 0
        has_estimate = False

        movement_type = raw.get("movement_type") if intent == "stock_adjustment" else None
        direction = raw.get("direction") if intent == "stock_adjustment" else None
        if intent == "stock_adjustment" and movement_type not in ("loss", "return", "adjustment"):
            movement_type = "adjustment"
        if intent == "stock_adjustment" and direction is None:
            direction = "decrease" if movement_type == "loss" else "increase"

        for raw_item in raw_items:
            qty_raw = raw_item.get("quantity")
            qty = Decimal(str(qty_raw)) if qty_raw is not None else None
            mentioned_price = to_xaf_int(raw_item.get("unit_price")) if raw_item.get("unit_price") is not None else None

            match = match_product(
                products,
                product_id=raw_item.get("product_id"),
                product_name=raw_item.get("product_name"),
            )
            if match.status == "matched" and match.product:
                product = match.product
                allow_dec = bool(product.get("allow_decimal_quantity", False))
                available = Decimal(str(product["quantity"]))
                catalog_sale = to_xaf_int(product["sale_price"]) or 0
                catalog_cost = to_xaf_int(product["purchase_price"]) or 0
                stock_warning: str | None = None

                if qty is not None:
                    try:
                        qty = validate_quantity_for_unit(
                            qty, product["unit"], allow_dec, field_label=f"La quantité pour « {product['name']} »"
                        )
                    except ValueError as exc:
                        stock_warning = str(exc)
                        warnings.append(str(exc))

                if intent == "sale" and qty is not None and available < qty:
                    stock_warning = (
                        f"Stock insuffisant pour {product['name']} "
                        f"(disponible : {format_quantity(available)} {product['unit']})."
                    )
                    warnings.append(stock_warning)

                if intent == "sale" and mentioned_price is not None and mentioned_price != catalog_sale:
                    warnings.append(
                        f"Prix mentionné ({_format_xaf(mentioned_price)}) différent du prix catalogue "
                        f"({_format_xaf(catalog_sale)}) pour {product['name']}."
                    )

                if intent == "stock_adjustment" and direction == "decrease" and qty is not None and available < qty:
                    stock_warning = (
                        f"Stock insuffisant pour appliquer la correction sur {product['name']} "
                        f"(disponible : {format_quantity(available)} {product['unit']})."
                    )
                    warnings.append(stock_warning)

                line_est: int | None = None
                if qty is not None:
                    if intent == "sale":
                        line_est = int((qty * Decimal(catalog_sale)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                        estimated_total += line_est
                        has_estimate = True
                    elif intent == "stock_entry":
                        effective_cost = mentioned_price if mentioned_price is not None else catalog_cost
                        line_est = int((qty * Decimal(effective_cost)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                        estimated_total += line_est
                        has_estimate = True

                proposal_items.append(
                    AIProposalItem(
                        product_id=product["id"],
                        product_name=product["name"],
                        unit=product["unit"],
                        allow_decimal_quantity=allow_dec,
                        quantity=qty,
                        mentioned_unit_price=mentioned_price,
                        catalog_unit_price=catalog_sale if intent == "sale" else catalog_cost,
                        unit_cost=mentioned_price if intent == "stock_entry" else catalog_cost,
                        available_stock=available,
                        estimated_total=line_est,
                        stock_warning=stock_warning,
                        match_status="matched",
                    )
                )
            elif match.status == "ambiguous":
                warnings.append(
                    f"Produit ambigu « {raw_item.get('product_name') or ''} » : choisissez le bon article."
                )
                proposal_items.append(
                    AIProposalItem(
                        product_name=raw_item.get("product_name"),
                        quantity=qty,
                        mentioned_unit_price=mentioned_price,
                        match_status="ambiguous",
                        candidates=match.candidates,
                    )
                )
            else:
                warnings.append(
                    f"Produit introuvable dans le catalogue : « {raw_item.get('product_name') or ''} »."
                )
                proposal_items.append(
                    AIProposalItem(
                        product_name=raw_item.get("product_name"),
                        quantity=qty,
                        mentioned_unit_price=mentioned_price,
                        match_status="not_found",
                    )
                )

        first = proposal_items[0] if proposal_items else None
        return AIProposal(
            type=intent,
            product_id=first.product_id if first else None,
            product_name=first.product_name if first else None,
            quantity=first.quantity if first else None,
            unit_price=first.mentioned_unit_price if first else None,
            movement_type=movement_type,
            direction=direction,
            note=raw.get("note"),
            items=proposal_items,
            estimated_total=estimated_total if has_estimate else None,
            warnings=warnings,
            requires_confirmation=True,
        )

    return AIProposal(
        type="unknown",
        warnings=["Je n'ai pas compris la demande. Essayez par exemple : « J'ai vendu 3 sacs de riz » ou « Combien ai-je vendu aujourd'hui ? »"],
        requires_confirmation=False,
    )


def interpret_message(connection, user_id: str, payload: AIInterpretRequest) -> dict[str, Any]:
    settings = get_settings()
    ai_rate_limiter.check(user_id, settings.ai_rate_limit_per_minute)
    ensure_business(connection, payload.business_id, user_id)

    products = connection.execute(
        """
        select id, name, unit, allow_decimal_quantity, quantity, purchase_price, sale_price
        from public.products
        where business_id = %s and is_active = true
        order by name
        """,
        (payload.business_id,),
    ).fetchall()

    provider = "local_parser"
    model_name: str | None = "rules-fr-v2"
    latency_ms = 0
    raw: dict[str, Any] | None = None

    started = time.perf_counter()
    if settings.ai_enable_local_parser:
        raw = parse_local_message(payload.message)
        latency_ms = int((time.perf_counter() - started) * 1000)

    if raw is None:
        if settings.has_ai_llm:
            try:
                llm_result = call_configured_llm(settings, payload.message, products)
                raw = llm_result.payload
                provider = llm_result.provider
                model_name = llm_result.model
                latency_ms = llm_result.latency_ms
            except RuntimeError as exc:
                raise HTTPException(
                    status_code=503,
                    detail="L'assistant IA externe est indisponible et la phrase n'a pas pu être comprise localement. Reformulez simplement ou utilisez le formulaire.",
                ) from exc
        else:
            raw = {"type": "unknown"}
            provider = "local_parser_no_match"
            model_name = "rules-fr-v2"

    intent = raw.get("type") or "unknown"

    # Read-only analytical questions
    if intent == "query":
        answer, data = _answer_query(connection, payload.business_id, user_id, products, raw)
        interaction = connection.execute(
            """
            insert into public.ai_interactions (
              profile_id, business_id, input_text, proposed_payload,
              confirmed, status, intent, provider, model_name, latency_ms, response_text
            )
            values (%s, %s, %s, %s, false, 'answered', 'query', %s, %s, %s, %s)
            returning id
            """,
            (
                user_id,
                payload.business_id,
                payload.message,
                json.dumps(raw, default=str),
                provider,
                model_name,
                latency_ms,
                answer,
            ),
        ).fetchone()
        return {
            "interaction_id": interaction["id"],
            "mode": "answer",
            "provider": provider,
            "model": model_name,
            "latency_ms": latency_ms,
            "answer": answer,
            "data": data,
            "requires_confirmation": False,
        }

    proposal = _build_validated_proposal(raw, products)
    status_val = "pending" if proposal.requires_confirmation else "failed"
    expires_at = (
        datetime.now(timezone.utc) + timedelta(minutes=settings.ai_proposal_ttl_minutes)
        if proposal.requires_confirmation
        else None
    )

    interaction = connection.execute(
        """
        insert into public.ai_interactions (
          profile_id, business_id, input_text, proposed_payload,
          confirmed, status, intent, provider, model_name, latency_ms, expires_at
        )
        values (%s, %s, %s, %s, false, %s, %s, %s, %s, %s, %s)
        returning id
        """,
        (
            user_id,
            payload.business_id,
            payload.message,
            json.dumps(proposal.model_dump(mode="json")),
            status_val,
            proposal.type,
            provider,
            model_name,
            latency_ms,
            expires_at,
        ),
    ).fetchone()

    return {
        "interaction_id": interaction["id"],
        "mode": "proposal" if proposal.requires_confirmation else "unknown",
        "provider": provider,
        "model": model_name,
        "latency_ms": latency_ms,
        "expires_at": expires_at,
        "proposal": proposal.model_dump(mode="json"),
    }


def confirm_interaction(connection, user_id: str, payload: AIConfirmRequest) -> dict[str, Any]:
    interaction = connection.execute(
        """
        select id, business_id, proposed_payload, status, confirmed, expires_at
        from public.ai_interactions
        where id = %s and profile_id = %s
        for update
        """,
        (payload.interaction_id, user_id),
    ).fetchone()
    if not interaction:
        raise HTTPException(status_code=404, detail="Proposition IA introuvable")
    if interaction["confirmed"] or interaction["status"] != "pending":
        raise HTTPException(status_code=409, detail="Cette proposition IA a déjà été traitée ou annulée.")

    if interaction["expires_at"] and interaction["expires_at"] < datetime.now(timezone.utc):
        connection.execute(
            "update public.ai_interactions set status = 'expired' where id = %s",
            (payload.interaction_id,),
        )
        raise HTTPException(status_code=410, detail="Cette proposition IA a expiré. Relancez l'analyse.")

    proposal = AIProposal.model_validate(interaction["proposed_payload"])
    business_id = interaction["business_id"]
    ensure_business(connection, business_id, user_id)

    if proposal.type == "expense":
        amount = payload.amount_override if payload.amount_override is not None else proposal.amount
        category = payload.category_override or proposal.category
        if not amount or not category:
            raise HTTPException(status_code=422, detail="Montant ou catégorie manquant pour la dépense.")
        result = op_service.create_expense(
            connection,
            user_id,
            ExpenseCreate(
                business_id=business_id,
                category=category,
                amount=amount,
                description=payload.note or proposal.note or "Saisie via assistant IA",
                client_request_id=f"ai-{payload.interaction_id}",
            ),
        )
        result_type = "expense"

    elif proposal.type == "stock_entry":
        if payload.items_override:
            item = payload.items_override[0]
            product_id = item.product_id
            quantity = item.quantity
            unit_cost = item.unit_cost
        else:
            if not proposal.items or not proposal.items[0].product_id or proposal.items[0].quantity is None:
                raise HTTPException(status_code=422, detail="Produit ou quantité manquant pour l'entrée de stock.")
            first = proposal.items[0]
            product_id = first.product_id
            quantity = first.quantity
            unit_cost = first.mentioned_unit_price
        result = op_service.add_stock(
            connection,
            user_id,
            StockEntryCreate(
                business_id=business_id,
                product_id=product_id,
                quantity=quantity,
                unit_cost=unit_cost,
                note=payload.note or proposal.note or "Saisie via assistant IA",
                client_request_id=f"ai-{payload.interaction_id}",
            ),
            reason="ai_restock",
        )
        result_type = "stock_entry"

    elif proposal.type == "stock_adjustment":
        if payload.items_override:
            item = payload.items_override[0]
            product_id = item.product_id
            quantity = item.quantity
        else:
            if not proposal.items or not proposal.items[0].product_id or proposal.items[0].quantity is None:
                raise HTTPException(status_code=422, detail="Produit ou quantité manquant pour la correction.")
            first = proposal.items[0]
            product_id = first.product_id
            quantity = first.quantity
        result = op_service.adjust_stock(
            connection,
            user_id,
            StockAdjustmentCreate(
                business_id=business_id,
                product_id=product_id,
                movement_type=proposal.movement_type or "adjustment",
                quantity=quantity,
                direction=proposal.direction,
                note=payload.note or proposal.note or "Correction via assistant IA",
                client_request_id=f"ai-{payload.interaction_id}",
            ),
        )
        result_type = "stock_adjustment"

    elif proposal.type == "sale":
        sale_items: list[SaleItemCreate] = []
        if payload.items_override:
            for ov in payload.items_override:
                sale_items.append(
                    SaleItemCreate(
                        product_id=ov.product_id,
                        quantity=ov.quantity,
                        unit_sale_price=ov.unit_sale_price,
                    )
                )
        else:
            if not proposal.items:
                raise HTTPException(status_code=422, detail="Aucun article à vendre.")
            for item in proposal.items:
                if item.product_id is None or item.quantity is None:
                    raise HTTPException(
                        status_code=422,
                        detail="Certains produits doivent être précisés avant de confirmer la vente.",
                    )
                sale_items.append(
                    SaleItemCreate(
                        product_id=item.product_id,
                        quantity=item.quantity,
                        unit_sale_price=item.mentioned_unit_price if payload.use_mentioned_price else None,
                    )
                )
        result = op_service.record_sale(
            connection,
            user_id,
            SaleCreate(
                business_id=business_id,
                items=sale_items,
                client_request_id=f"ai-{payload.interaction_id}",
            ),
        )
        result_type = "sale"
    else:
        raise HTTPException(status_code=422, detail="Type d'opération IA non confirmable.")

    connection.execute(
        """
        update public.ai_interactions
        set confirmed = true, status = 'confirmed', result_reference_id = %s,
            confirmed_at = now(), error_message = null
        where id = %s
        """,
        (result["id"], payload.interaction_id),
    )
    return {"type": result_type, "interaction_id": payload.interaction_id, "result": result}


def cancel_interaction(connection, interaction_id: UUID, user_id: str) -> dict[str, Any]:
    row = connection.execute(
        """
        update public.ai_interactions
        set status = 'cancelled'
        where id = %s and profile_id = %s and status = 'pending' and confirmed = false
        returning id
        """,
        (interaction_id, user_id),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Proposition IA en attente introuvable")
    return {"id": row["id"], "status": "cancelled"}


def list_interactions(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    limit: int = 30,
) -> list[dict[str, Any]]:
    ensure_business(connection, business_id, user_id)
    rows = connection.execute(
        """
        select id, input_text, intent, status, provider, model_name, latency_ms,
               confirmed, result_reference_id, response_text, error_message,
               created_at, confirmed_at
        from public.ai_interactions
        where business_id = %s and profile_id = %s
        order by created_at desc
        limit %s
        """,
        (business_id, user_id, limit),
    ).fetchall()
    return list(rows)
