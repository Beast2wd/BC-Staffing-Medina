import re
from typing import Iterable, Optional

from fastapi import HTTPException

from database import db

_MEDIC_UNIT = re.compile(r"medic|ambulance|\bems\b|\brescue\b", re.I)


def is_medic_only(rank: str) -> bool:
    r = (rank or "").lower()
    return bool(re.search(r"paramedic|\bemt\b", r)) and not re.search(r"firefighter|engineer|officer|captain|lieutenant|chief", r)


def assert_fire_apparatus_ok(people: Iterable[dict], apparatus_name: Optional[str]):
    """Paramedic-only members may ride medic units / ambulances only."""
    if not apparatus_name or _MEDIC_UNIT.search(apparatus_name):
        return
    for p in people:
        if p and is_medic_only(p.get("rank")):
            raise HTTPException(status_code=400, detail=f"{p.get('name')} is a {p.get('rank')} and is not qualified to ride on fire apparatus ({apparatus_name}). Assign them to a medic unit or ambulance.")


async def assert_crew_ok(tenant_id: Optional[str], personnel_ids: Iterable[str], apparatus_name: Optional[str]):
    ids = [i for i in personnel_ids or [] if i]
    if not ids or not apparatus_name or _MEDIC_UNIT.search(apparatus_name):
        return
    q = {"id": {"$in": ids}}
    if tenant_id:
        q["tenant_id"] = tenant_id
    assert_fire_apparatus_ok(await db.personnel.find(q, {"_id": 0, "name": 1, "rank": 1}).to_list(50), apparatus_name)
