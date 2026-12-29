from fastapi import APIRouter

from app.api.auth import router as auth_router
from app.integrations.wix import router as wix_router
from app.modules.contact_messages.router import router as contact_messages_router
from app.modules.health.router import router as health_router
from app.modules.mny.booking_access import router as booking_access_router
from app.modules.mny.letter_batches import router as letter_batches_router
from app.modules.mny.outreach import router as mny_outreach_router
from app.modules.mny.outreach_jobs import jobs_router
from app.modules.mny.outreach_templates import router as outreach_templates_router
from app.modules.mny.public_map import router as public_map_router
from app.modules.mny.router import router as mny_router
from app.modules.mny.segments import router as mny_segments_router
from app.modules.mny.spots import router as mny_spots_router
from app.modules.mny.vendor_documents import router as vendor_documents_router
from app.modules.mny.vendor_email import router as vendor_email_router
from app.modules.mny.vendor_events import events_router
from app.modules.mny.vendor_templates import router as vendor_templates_router
from app.modules.outlook.router import router as outlook_router
from app.modules.presentations.router import router as presentations_router

router = APIRouter(prefix="/api/v1")
router.include_router(auth_router)
router.include_router(health_router)
router.include_router(presentations_router)
router.include_router(mny_router)
router.include_router(booking_access_router)
router.include_router(public_map_router)
router.include_router(mny_outreach_router)
router.include_router(mny_segments_router)
router.include_router(outreach_templates_router)
router.include_router(jobs_router)
router.include_router(letter_batches_router)
router.include_router(events_router)
router.include_router(vendor_documents_router)
router.include_router(vendor_email_router)
router.include_router(vendor_templates_router)
router.include_router(mny_spots_router)
router.include_router(wix_router)
router.include_router(contact_messages_router)
router.include_router(outlook_router)
