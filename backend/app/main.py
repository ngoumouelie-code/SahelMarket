from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db import close_pool
from .routes import ai, businesses, exports, operations, products, profile, reports

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    close_pool()


app = FastAPI(title=settings.app_name, version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)

app.include_router(profile.router, prefix="/api/v1")
app.include_router(businesses.router, prefix="/api/v1")
app.include_router(products.router, prefix="/api/v1")
app.include_router(operations.router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")
app.include_router(exports.router, prefix="/api/v1")
app.include_router(ai.router, prefix="/api/v1")


@app.get("/health", tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "sahelmarket-api", "version": "0.2.0"}
