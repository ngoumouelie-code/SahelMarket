import json
import urllib.error
import urllib.request
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from ..auth import CurrentUser, get_current_user
from ..config import get_settings
from ..db import get_connection
from ..schemas import AIConfirmRequest, AIInterpretRequest, AIProposal
from .products import ensure_business

router = APIRouter(prefix="/ai", tags=["ai"])


def call_model(message: str, products: list[dict]) -> dict:
    settings = get_settings()
    if not settings.ai_api_key:
        raise HTTPException(status_code=503, detail="AI_API_KEY n'est pas configurée")
    catalog = [{'id': str(product['id']), 'name': product['name'], 'unit': product['unit']} for product in products]
    body = {
        'model': settings.ai_model,
        'temperature': 0,
        'response_format': {'type': 'json_object'},
        'messages': [
            {'role': 'system', 'content': 'Tu es un assistant de gestion commerciale. Retourne uniquement un objet JSON valide. Identifie sale, expense ou stock_entry. Utilise XAF. Ne crée jamais de produit absent du catalogue. requires_confirmation doit toujours être true. Format: {"type":"sale|expense|stock_entry","product_id":"uuid ou null","product_name":"string ou null","quantity":number ou null,"unit_price":number ou null,"amount":number ou null,"category":"transport|rent|electricity|labor|other ou null","currency":"XAF","requires_confirmation":true}.'},
            {'role': 'user', 'content': f'Catalogue: {json.dumps(catalog, ensure_ascii=False)}\nMessage: {message}'},
        ],
    }
    request = urllib.request.Request(settings.ai_api_url, data=json.dumps(body).encode('utf-8'), headers={'Authorization': f'Bearer {settings.ai_api_key}', 'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.loads(response.read().decode('utf-8'))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail='Le service IA est temporairement indisponible') from exc
    try:
        return json.loads(result['choices'][0]['message']['content'])
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail='Réponse IA invalide') from exc


@router.post('/interpret')
def interpret(payload: AIInterpretRequest, user: CurrentUser = Depends(get_current_user)) -> dict:
    with get_connection() as connection:
        ensure_business(connection, payload.business_id, user.id)
        products = connection.execute('select id, name, unit from public.products where business_id = %s and is_active order by name', (payload.business_id,)).fetchall()
        raw_proposal = call_model(payload.message, products)
        try:
            proposal = AIProposal.model_validate(raw_proposal)
        except Exception as exc:
            raise HTTPException(status_code=502, detail='La proposition IA ne respecte pas le format attendu') from exc
        if proposal.type in ('sale', 'stock_entry'):
            if proposal.quantity is None:
                raise HTTPException(status_code=422, detail='La quantité est obligatoire pour cette opération')
            if proposal.product_id is None and proposal.product_name:
                matches = [product for product in products if product['name'].strip().casefold() == proposal.product_name.strip().casefold()]
                if len(matches) == 1:
                    proposal = proposal.model_copy(update={'product_id': matches[0]['id'], 'product_name': matches[0]['name']})
                else:
                    raise HTTPException(status_code=422, detail='Produit introuvable ou ambigu dans le catalogue')
            if proposal.product_id is None:
                raise HTTPException(status_code=422, detail='Le produit est obligatoire pour cette opération')
        if proposal.type == 'expense' and (proposal.amount is None or proposal.category is None):
            raise HTTPException(status_code=422, detail='Montant ou catégorie manquant pour la dépense')
        if proposal.product_id and not any(product['id'] == proposal.product_id for product in products):
            raise HTTPException(status_code=422, detail='Le produit proposé n’appartient pas à ce commerce')
        interaction = connection.execute('insert into public.ai_interactions (profile_id, business_id, input_text, proposed_payload, confirmed) values (%s,%s,%s,%s,false) returning id', (user.id, payload.business_id, payload.message, json.dumps(proposal.model_dump(mode='json')))).fetchone()
    return {'interaction_id': interaction['id'], 'proposal': proposal.model_dump(mode='json')}


@router.post('/confirm')
def confirm(payload: AIConfirmRequest, user: CurrentUser = Depends(get_current_user)) -> dict[str, str | UUID | Decimal]:
    with get_connection() as connection:
        interaction = connection.execute('select id, business_id, proposed_payload from public.ai_interactions where id = %s and profile_id = %s and confirmed = false for update', (payload.interaction_id, user.id)).fetchone()
        if not interaction:
            raise HTTPException(status_code=404, detail='Proposition IA introuvable ou déjà confirmée')
        proposal = AIProposal.model_validate(interaction['proposed_payload'])
        business_id = interaction['business_id']
        ensure_business(connection, business_id, user.id)
        if proposal.type == 'expense':
            if proposal.amount is None or proposal.category is None:
                raise HTTPException(status_code=422, detail='Montant ou catégorie manquant')
            created = connection.execute('insert into public.expenses (business_id, category, amount, description, created_by) values (%s,%s,%s,%s,%s) returning id', (business_id, proposal.category, proposal.amount, 'Saisie via assistant IA', user.id)).fetchone()
            result = {'id': created['id'], 'type': 'expense'}
        elif proposal.type == 'stock_entry':
            if proposal.product_id is None or proposal.quantity is None:
                raise HTTPException(status_code=422, detail='Produit ou quantité manquant')
            product = connection.execute('select id from public.products where id = %s and business_id = %s and is_active for update', (proposal.product_id, business_id)).fetchone()
            if not product: raise HTTPException(status_code=404, detail='Produit introuvable')
            connection.execute('update public.products set quantity = quantity + %s, purchase_price = coalesce(%s, purchase_price), updated_at = now() where id = %s', (proposal.quantity, proposal.unit_price, proposal.product_id))
            created = connection.execute("insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, unit_cost, note, created_by) values (%s,%s,'purchase',%s,%s,'Saisie via assistant IA',%s) returning id", (business_id, proposal.product_id, proposal.quantity, proposal.unit_price, user.id)).fetchone()
            result = {'id': created['id'], 'type': 'stock_entry'}
        else:
            if proposal.product_id is None or proposal.quantity is None: raise HTTPException(status_code=422, detail='Produit ou quantité manquant')
            product = connection.execute('select id, name, quantity, sale_price, purchase_price from public.products where id = %s and business_id = %s and is_active for update', (proposal.product_id, business_id)).fetchone()
            if not product: raise HTTPException(status_code=404, detail='Produit introuvable')
            if product['quantity'] < proposal.quantity: raise HTTPException(status_code=409, detail=f"Stock insuffisant pour {product['name']}")
            sale = connection.execute('insert into public.sales (business_id, created_by) values (%s,%s) returning id', (business_id, user.id)).fetchone()
            connection.execute('insert into public.sale_items (sale_id, product_id, quantity, unit_sale_price, unit_cost_price) values (%s,%s,%s,%s,%s)', (sale['id'], product['id'], proposal.quantity, product['sale_price'], product['purchase_price']))
            connection.execute('update public.products set quantity = quantity - %s, updated_at = now() where id = %s', (proposal.quantity, product['id']))
            connection.execute("insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, unit_cost, reference_id, created_by) values (%s,%s,'sale',%s,%s,%s,%s)", (business_id, product['id'], -proposal.quantity, product['purchase_price'], sale['id'], user.id))
            connection.execute('update public.sales set total_amount = %s, total_cost = %s where id = %s', (proposal.quantity * product['sale_price'], proposal.quantity * product['purchase_price'], sale['id']))
            result = {'id': sale['id'], 'type': 'sale'}
        connection.execute('update public.ai_interactions set confirmed = true where id = %s', (payload.interaction_id,))
    return result

