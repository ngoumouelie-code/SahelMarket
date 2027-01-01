from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..services import reports as report_service
from ..services.common import PeriodPreset

router = APIRouter(prefix="/exports", tags=["exports"])


@router.get("/{dataset}")
def export_dataset(
    dataset: report_service.ExportDataset,
    business_id: UUID,
    export_format: Literal["csv", "json"] = Query(default="csv", alias="format"),
    period: PeriodPreset | None = Query(default=None),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
):
    with get_connection() as connection:
        headers, rows = report_service.export_dataset_rows(
            connection,
            business_id,
            user.id,
            dataset,
            period=period,
            start=start,
            end=end,
        )

    if export_format == "json":
        return {"dataset": dataset, "headers": headers, "count": len(rows), "rows": rows}

    csv_content = report_service.rows_to_csv(headers, rows)
    return Response(
        content=csv_content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="sahelmarket-{dataset}.csv"'},
    )
