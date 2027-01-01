"""Profile and business management services."""

from uuid import UUID

from fastapi import HTTPException

from ..auth import CurrentUser
from ..schemas import BusinessCreate, BusinessOut, BusinessUpdate, ProfileOut, ProfileUpdate
from .common import get_zoneinfo


def get_profile(connection, user: CurrentUser) -> ProfileOut:
    connection.execute(
        "insert into public.profiles (id) values (%s) on conflict (id) do nothing",
        (user.id,),
    )
    row = connection.execute(
        "select id, full_name, phone from public.profiles where id = %s",
        (user.id,),
    ).fetchone()
    return ProfileOut(
        id=row["id"],
        full_name=row["full_name"],
        phone=row["phone"],
        email=user.email,
    )


def update_profile(connection, user: CurrentUser, payload: ProfileUpdate) -> ProfileOut:
    connection.execute(
        "insert into public.profiles (id) values (%s) on conflict (id) do nothing",
        (user.id,),
    )
    fields = payload.model_dump(exclude_unset=True)
    if fields:
        assignments = ", ".join(f"{key} = %s" for key in fields)
        values = list(fields.values()) + [user.id]
        row = connection.execute(
            f"update public.profiles set {assignments}, updated_at = now() where id = %s returning id, full_name, phone",
            values,
        ).fetchone()
    else:
        row = connection.execute(
            "select id, full_name, phone from public.profiles where id = %s",
            (user.id,),
        ).fetchone()
    return ProfileOut(
        id=row["id"],
        full_name=row["full_name"],
        phone=row["phone"],
        email=user.email,
    )


def list_businesses(connection, user_id: str) -> list[BusinessOut]:
    rows = connection.execute(
        "select id, name, currency, timezone from public.businesses where owner_id = %s order by created_at",
        (user_id,),
    ).fetchall()
    return [BusinessOut(**row) for row in rows]


def create_business(connection, user_id: str, payload: BusinessCreate) -> BusinessOut:
    tz_name = str(get_zoneinfo(payload.timezone))
    connection.execute(
        "insert into public.profiles (id) values (%s) on conflict (id) do nothing",
        (user_id,),
    )
    row = connection.execute(
        """
        insert into public.businesses (owner_id, name, timezone)
        values (%s, %s, %s)
        returning id, name, currency, timezone
        """,
        (user_id, payload.name, tz_name),
    ).fetchone()
    return BusinessOut(**row)


def update_business(connection, business_id: UUID, user_id: str, payload: BusinessUpdate) -> BusinessOut:
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=400, detail="Aucun champ à modifier")
    if "timezone" in fields:
        fields["timezone"] = str(get_zoneinfo(fields["timezone"]))
    assignments = ", ".join(f"{key} = %s" for key in fields)
    values = list(fields.values()) + [business_id, user_id]
    row = connection.execute(
        f"""
        update public.businesses
        set {assignments}, updated_at = now()
        where id = %s and owner_id = %s
        returning id, name, currency, timezone
        """,
        values,
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Commerce introuvable")
    return BusinessOut(**row)
