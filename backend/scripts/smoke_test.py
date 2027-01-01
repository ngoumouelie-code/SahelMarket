"""End-to-end integration verification for SahelMarket AI backend v0.2.

Safe by design:
- Never prints API keys, DATABASE_URL, or secrets.
- Runs all database write tests inside a single transaction that is ALWAYS rolled back,
  so zero test rows remain in your Supabase database.
- Reports the exact HTTP status / safe message for primary & fallback AI providers.

Usage (from project root D:\\SahelMarket):
    py -m backend.scripts.smoke_test
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
import sys
import time
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row
from fastapi import HTTPException

from backend.app.ai import llm_client, service as ai_service
from backend.app.config import get_settings
from backend.app.schemas import (
    AIConfirmRequest,
    AIInterpretRequest,
    BusinessCreate,
    ExpenseCreate,
    ProductBulkCreate,
    ProductBulkItem,
    ProductCreate,
    ProductUpdate,
    SaleCancelRequest,
    SaleCreate,
    SaleItemCreate,
    StockAdjustmentCreate,
    StockEntryCreate,
)
from backend.app.services import businesses as biz_service
from backend.app.services import operations as op_service
from backend.app.services import products as prod_service
from backend.app.services import reports as report_service

try:
    import httpx2 as httpx
except ImportError:
    import httpx  # type: ignore[no-redef]


def _ok(label: str, detail: str = "") -> None:
    suffix = f" — {detail}" if detail else ""
    print(f"  [OK]   {label}{suffix}")


def _warn(label: str, detail: str = "") -> None:
    suffix = f" — {detail}" if detail else ""
    print(f"  [WARN] {label}{suffix}")


def _fail(label: str, detail: str = "") -> None:
    suffix = f" — {detail}" if detail else ""
    print(f"  [FAIL] {label}{suffix}")


def check_llm_provider(label: str, url: str, key: str, model: str, timeout: float) -> bool:
    if not key.strip() and "localhost" not in url:
        _warn(f"LLM {label}", "clé non configurée (ignoré)")
        return False
    catalog = [
        {
            "id": "00000000-0000-0000-0000-000000000001",
            "name": "Riz parfumé",
            "unit": "sac",
            "allow_decimal_quantity": False,
        }
    ]
    body = {
        "model": model,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": llm_client._SYSTEM_PROMPT},
            {
                "role": "user",
                "content": f"Catalogue: {json.dumps(catalog, ensure_ascii=False)}\n"
                "Message: Client a pris trois sacs du riz qui sent bon pour soixante mille francs au total",
            },
        ],
    }
    headers = {"Content-Type": "application/json"}
    if key.strip():
        headers["Authorization"] = f"Bearer {key.strip()}"
    started = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(url, headers=headers, json=body)
            if resp.status_code == 400 and "response_format" in resp.text.lower():
                body.pop("response_format", None)
                resp = client.post(url, headers=headers, json=body)
        elapsed = int((time.perf_counter() - started) * 1000)
        if resp.status_code != 200:
            snippet = resp.text[:280].replace("\n", " ")
            if key.strip():
                snippet = snippet.replace(key.strip(), "***")
            _fail(f"LLM {label} ({model})", f"HTTP {resp.status_code} ({elapsed} ms) : {snippet}")
            return False
        data = resp.json()
        parsed = llm_client._extract_json(data["choices"][0]["message"]["content"])
        _ok(f"LLM {label} ({model})", f"{elapsed} ms | type={parsed.get('type')} | items={len(parsed.get('items') or [])}")
        return True
    except Exception as exc:  # noqa: BLE001
        msg = str(exc)
        if key.strip():
            msg = msg.replace(key.strip(), "***")
        _fail(f"LLM {label} ({model})", msg[:280])
        return False


def check_schema_and_rls(conn) -> bool:
    ok = True
    expected_tables = [
        "profiles",
        "businesses",
        "products",
        "sales",
        "sale_items",
        "expenses",
        "stock_movements",
        "ai_interactions",
        "product_price_history",
    ]
    rows = conn.execute(
        """
        select tablename, rowsecurity
        from pg_tables
        where schemaname = 'public' and tablename = any(%s)
        """,
        (expected_tables,),
    ).fetchall()
    found = {r["tablename"]: bool(r["rowsecurity"]) for r in rows}
    for tbl in expected_tables:
        if tbl not in found:
            _fail(f"Table public.{tbl}", "manquante (exécutez patch_backend_v2.sql)")
            ok = False
        elif not found[tbl]:
            _fail(f"RLS public.{tbl}", "désactivé !")
            ok = False
    if ok:
        _ok("Tables & RLS", f"{len(expected_tables)}/9 présentes avec RLS actif")

    required_columns = [
        ("products", "allow_decimal_quantity"),
        ("sales", "status"),
        ("sales", "client_request_id"),
        ("expenses", "client_request_id"),
        ("stock_movements", "client_request_id"),
        ("ai_interactions", "status"),
        ("ai_interactions", "result_reference_id"),
        ("product_price_history", "effective_unit_cost"),
    ]
    col_ok = True
    for table, col in required_columns:
        exists = conn.execute(
            """
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = %s and column_name = %s
            """,
            (table, col),
        ).fetchone()
        if not exists:
            _fail(f"Colonne {table}.{col}", "manquante")
            col_ok = False
            ok = False
    if col_ok:
        _ok("Colonnes migration v2", f"{len(required_columns)}/{len(required_columns)} présentes")
    return ok


def run_rollback_functional_tests(conn) -> bool:
    profile = conn.execute("select id from public.profiles limit 1").fetchone()
    if not profile:
        _warn(
            "Tests métier transactionnels",
            "Aucun profil trouvé dans public.profiles — créez un compte dans l'app avant ce test.",
        )
        return True

    user_id = str(profile["id"])
    tag = uuid4().hex[:8]
    print(f"  (Exécution isolée avec rollback final, profil={user_id[:8]}…)")

    # 1. Business creation & update
    biz = biz_service.create_business(
        conn, user_id, BusinessCreate(name=f"__smoke_test_{tag}", timezone="Africa/Douala")
    )
    _ok("Business create", f"{biz.name} ({biz.timezone})")

    # 2. Products: discrete int + weight decimal + duplicate check + bulk import
    riz = prod_service.create_product(
        conn,
        user_id,
        ProductCreate(
            business_id=biz.id,
            name="Riz parfumé",
            category="Alimentaire",
            unit="sacs",
            purchase_price=18000,
            sale_price=22000,
            quantity=Decimal("10"),
            low_stock_threshold=Decimal("5"),
        ),
    )
    assert riz.unit == "sac" and riz.allow_decimal_quantity is False
    _ok("Produit entier (sac)", f"normalisé '{riz.unit}', qty={riz.quantity}")

    sucre = prod_service.create_product(
        conn,
        user_id,
        ProductCreate(
            business_id=biz.id,
            name="Sucre en poudre",
            category="Alimentaire",
            unit="kilos",
            purchase_price=650,
            sale_price=800,
            quantity=Decimal("12.5"),
            low_stock_threshold=Decimal("3"),
        ),
    )
    assert sucre.unit == "kg" and sucre.allow_decimal_quantity is True
    _ok("Produit décimal (kg)", f"normalisé '{sucre.unit}', qty={sucre.quantity}")

    try:
        prod_service.create_product(
            conn,
            user_id,
            ProductCreate(
                business_id=biz.id,
                name="riz parfumé",
                unit="sac",
                purchase_price=18000,
                sale_price=22000,
                quantity=Decimal("1"),
                low_stock_threshold=Decimal("1"),
            ),
        )
        _fail("Anti-doublon produit", "aurait dû lever 409")
        return False
    except HTTPException as exc:
        assert exc.status_code == 409
        _ok("Anti-doublon produit", "rejet 409 confirmé")

    bulk = prod_service.bulk_create_products(
        conn,
        user_id,
        ProductBulkCreate(
            business_id=biz.id,
            items=[
                ProductBulkItem(name="Riz parfumé", unit="sac", purchase_price=18000, sale_price=22000),
                ProductBulkItem(name="Huile végétale", unit="carton", purchase_price=10000, sale_price=12000, quantity=Decimal("8"), low_stock_threshold=Decimal("2")),
            ],
            skip_duplicates=True,
        ),
    )
    assert bulk["created_count"] == 1 and bulk["skipped_count"] == 1
    huile = bulk["created"][0]
    _ok("Import en lot (/bulk)", f"créés={bulk['created_count']}, ignorés={bulk['skipped_count']}")

    # 3. Stock entry with CMP + price history + margin warning
    stock_res = op_service.add_stock(
        conn,
        user_id,
        StockEntryCreate(
            business_id=biz.id,
            product_id=riz.id,
            quantity=Decimal("10"),
            unit_cost=21000,
            note="Hausse fournisseur test",
        ),
    )
    assert stock_res["new_purchase_price"] == 19500  # (10*18000 + 10*21000)/20
    assert stock_res["price_history_recorded"] is True
    _ok(
        "Réappro CMP + historique prix",
        f"18000 -> 21000 (CMP={stock_res['new_purchase_price']} XAF) | warning={stock_res['margin_warning'] is not None}",
    )

    ph = prod_service.get_product_price_history(conn, riz.id, user_id, price_type="purchase")
    assert ph["summary"]["entries_count"] == 2
    assert ph["summary"]["first_price"] == 18000
    assert ph["summary"]["current_price"] == 19500
    assert ph["summary"]["first_supplier_cost"] == 18000
    assert ph["summary"]["last_supplier_cost"] == 21000
    assert ph["summary"]["supplier_change"] == 3000
    _ok(
        "Lecture historique prix",
        f"fournisseur {ph['summary']['first_supplier_cost']} -> {ph['summary']['last_supplier_cost']} "
        f"(+{ph['summary']['supplier_change_percent']} %), CMP={ph['summary']['current_price']}",
    )

    # 4. Reject decimal sale on discrete unit
    try:
        op_service.record_sale(
            conn,
            user_id,
            SaleCreate(business_id=biz.id, items=[SaleItemCreate(product_id=riz.id, quantity=Decimal("1.5"))]),
        )
        _fail("Rejet quantité décimale sur sac", "aurait dû lever 422")
        return False
    except HTTPException as exc:
        assert exc.status_code == 422
        _ok("Rejet décimale sur unité discrète", "422 confirmé")

    # 5. Multi-item sale + idempotency
    idem_key = f"smoke-sale-{tag}"
    sale1 = op_service.record_sale(
        conn,
        user_id,
        SaleCreate(
            business_id=biz.id,
            client_request_id=idem_key,
            items=[
                SaleItemCreate(product_id=riz.id, quantity=Decimal("2")),
                SaleItemCreate(product_id=sucre.id, quantity=Decimal("1.5")),
            ],
        ),
    )
    sale_dup = op_service.record_sale(
        conn,
        user_id,
        SaleCreate(
            business_id=biz.id,
            client_request_id=idem_key,
            items=[SaleItemCreate(product_id=riz.id, quantity=Decimal("2"))],
        ),
    )
    assert sale1["status"] == "created" and sale_dup["status"] == "duplicate_ignored"
    assert sale1["total_amount"] == 2 * 22000 + 1200
    _ok("Vente multi-produits + idempotence", f"total={sale1['total_amount']} XAF, marge={sale1['gross_margin']} XAF")

    # 6. Loss & return adjustments
    loss = op_service.adjust_stock(
        conn,
        user_id,
        StockAdjustmentCreate(
            business_id=biz.id, product_id=huile.id, movement_type="loss", quantity=Decimal("1"), note="Casse test"
        ),
    )
    assert loss["quantity_delta"] == Decimal("-1")
    _ok("Ajustement stock (perte)", f"nouveau stock={loss['new_quantity']}")

    # 7. Cancel sale (reversal)
    cancelled = op_service.cancel_sale(
        conn, sale1["id"], user_id, SaleCancelRequest(business_id=biz.id, reason="Test extourne")
    )
    assert cancelled["status"] == "cancelled"
    _ok("Annulation vente (extourne)", f"articles restaurés={cancelled['restored_items_count']}")

    # 8. Expense + dashboard + reports + export CSV
    op_service.create_expense(
        conn, user_id, ExpenseCreate(business_id=biz.id, category="transport", amount=5000, description="Taxi marché")
    )
    dash = report_service.get_dashboard(conn, biz.id, user_id, period="today")
    assert dash["expenses"] == 5000 and dash["products_count"] == 3 and dash["sales_count"] == 0, (
        f"Dashboard inattendu après extourne : {dash}"
    )
    _ok("Dashboard (Africa/Douala)", f"produits={dash['products_count']}, dépenses={dash['expenses']} XAF, ventes_actives={dash['sales_count']}")

    headers, rows = report_service.export_dataset_rows(conn, biz.id, user_id, "price_history", period="today")
    csv_out = report_service.rows_to_csv(headers, rows)
    assert len(rows) >= 4 and "effective_unit_cost_xaf" in csv_out
    _ok("Export CSV (Google Sheets ready)", f"{len(rows)} lignes de price_history")

    # 9. Manual price update records history
    prod_service.update_product(conn, huile.id, user_id, ProductUpdate(sale_price=12500, price_change_note="Ajustement test"))
    huile_ph = prod_service.get_product_price_history(conn, huile.id, user_id, price_type="sale")
    assert huile_ph["summary"]["entries_count"] == 2
    _ok("Historique prix de vente", f"12000 -> {huile_ph['summary']['current_price']} XAF")

    # 10. AI end-to-end (local parser -> query + proposal -> confirm -> cancel)
    ai_q = ai_service.interpret_message(
        conn, user_id, AIInterpretRequest(business_id=biz.id, message="Comment a évolué le prix d'achat du riz ?")
    )
    assert ai_q["mode"] == "answer" and ai_q["provider"] == "local_parser"
    _ok("IA question prix (local)", ai_q["answer"])

    ai_sale = ai_service.interpret_message(
        conn, user_id, AIInterpretRequest(business_id=biz.id, message="J'ai vendu 2 sacs de riz parfumé à 22 000 francs")
    )
    assert ai_sale["mode"] == "proposal"
    ai_conf = ai_service.confirm_interaction(conn, user_id, AIConfirmRequest(interaction_id=ai_sale["interaction_id"]))
    assert ai_conf["type"] == "sale" and ai_conf["result"]["total_amount"] == 44000
    _ok("IA vente -> confirmation", f"total={ai_conf['result']['total_amount']} XAF ({ai_sale['provider']})")

    ai_pending = ai_service.interpret_message(
        conn, user_id, AIInterpretRequest(business_id=biz.id, message="J'ai dépensé 2 500 francs pour le transport")
    )
    ai_cancel = ai_service.cancel_interaction(conn, ai_pending["interaction_id"], user_id)
    assert ai_cancel["status"] == "cancelled"
    _ok("IA proposition -> annulation", "statut=cancelled")

    return True


def main() -> int:
    settings = get_settings()
    print("\n=== 1. Vérification des fournisseurs IA ===")
    p_ok = check_llm_provider(
        "Principal", settings.ai_api_url, settings.ai_api_key, settings.ai_model, settings.ai_timeout_seconds
    )
    f_ok = check_llm_provider(
        "Secours",
        settings.ai_fallback_api_url,
        settings.ai_fallback_api_key,
        settings.ai_fallback_model,
        settings.ai_timeout_seconds,
    )

    print("\n=== 2. Connexion Supabase & schéma v2 ===")
    db_ok = True
    try:
        conn = psycopg.connect(settings.database_url, row_factory=dict_row, autocommit=False)
    except Exception as exc:  # noqa: BLE001
        _fail("Connexion PostgreSQL", str(exc)[:240])
        return 1

    try:
        version = conn.execute("select current_database() as db").fetchone()
        _ok("Connexion PostgreSQL", f"base={version['db']}")
        schema_ok = check_schema_and_rls(conn)
        if schema_ok:
            print("\n=== 3. Tests d'intégration métier + IA (rollback garanti) ===")
            db_ok = run_rollback_functional_tests(conn)
        else:
            db_ok = False
    except Exception as exc:  # noqa: BLE001
        _fail("Erreur test d'intégration", repr(exc))
        db_ok = False
    finally:
        conn.rollback()
        conn.close()
        print("\n  [INFO] Transaction annulée (rollback) : aucune donnée de test conservée en base.")

    print("\n=== Résumé ===")
    print(f"  LLM Principal : {'OK' if p_ok else 'KO / ignoré'}")
    print(f"  LLM Secours   : {'OK' if f_ok else 'KO / ignoré'}")
    print(f"  Base & Métier : {'OK' if db_ok else 'KO'}")
    return 0 if (db_ok and (p_ok or f_ok)) else 1


if __name__ == "__main__":
    raise SystemExit(main())
