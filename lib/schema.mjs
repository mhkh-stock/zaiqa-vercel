// Whitelisted tables/columns for the generic Postgres store.
export const TABLES={
 "users": [
  "id",
  "name",
  "email",
  "phone",
  "contact_type",
  "role",
  "password_hash",
  "salt",
  "verified",
  "verification_code_hash",
  "verification_expires_at",
  "verification_attempts",
  "login_code_hash",
  "login_code_expires_at",
  "login_code_attempts",
  "reset_token_hash",
  "reset_expires_at",
  "reset_attempts",
  "status",
  "created_at"
 ],
 "sessions": [
  "id",
  "user_id",
  "token_hash",
  "csrf_token",
  "expires_at",
  "created_at"
 ],
 "vendors": [
  "id",
  "manager_id",
  "name",
  "slug",
  "category",
  "city",
  "area",
  "address",
  "description",
  "delivery_phone",
  "google_maps_url",
  "primary_image_url",
  "banner_url",
  "status",
  "open",
  "delivery_enabled",
  "delivery_fee_pkr",
  "min_order_pkr",
  "delivery_time",
  "subscription_plan",
  "subscription_expires_at",
  "approved_at",
  "rejection_reason",
  "suspension_reason",
  "halal_declared",
  "halal_verified",
  "payment_methods",
  "is_demo",
  "created_at",
  "updated_at"
 ],
 "vendor_update_requests": [
  "id",
  "vendor_id",
  "manager_id",
  "fields_json",
  "status",
  "admin_note",
  "created_at",
  "decided_at"
 ],
 "menu_items": [
  "id",
  "vendor_id",
  "name",
  "description",
  "price_pkr",
  "category",
  "image_url",
  "available",
  "created_at",
  "updated_at"
 ],
 "gallery_items": [
  "id",
  "vendor_id",
  "url",
  "caption",
  "status",
  "created_at"
 ],
 "payments": [
  "id",
  "manager_id",
  "vendor_id",
  "plan",
  "amount_pkr",
  "method",
  "reference_text",
  "proof_path",
  "status",
  "admin_note",
  "created_at",
  "decided_at"
 ],
 "certificates": [
  "id",
  "manager_id",
  "vendor_id",
  "cert_type",
  "file_path",
  "status",
  "admin_note",
  "created_at",
  "decided_at"
 ],
 "staff_assignments": [
  "id",
  "staff_id",
  "vendor_id",
  "created_at"
 ],
 "reviews": [
  "id",
  "vendor_id",
  "customer_id",
  "food",
  "hygiene",
  "value_rating",
  "overall",
  "delivery",
  "comment",
  "status",
  "flag_score",
  "created_at"
 ],
 "review_flags": [
  "id",
  "review_id",
  "reporter_id",
  "reason",
  "created_at"
 ],
 "contact_messages": [
  "id",
  "name",
  "email",
  "subject",
  "message",
  "created_at"
 ],
 "newsletter_subscribers": [
  "id",
  "email",
  "created_at"
 ],
 "audit_log": [
  "id",
  "actor_id",
  "actor_role",
  "action",
  "target_type",
  "target_id",
  "details",
  "created_at"
 ],
 "vendor_hours": [
  "id",
  "vendor_id",
  "day_of_week",
  "open_time",
  "close_time",
  "closed"
 ],
 "listing_reports": [
  "id",
  "vendor_id",
  "menu_item_id",
  "reporter_id",
  "type",
  "message",
  "status",
  "created_at"
 ],
 "saved_vendors": [
  "id",
  "user_id",
  "vendor_id",
  "created_at"
 ],
 "plans": [
  "id",
  "name",
  "days",
  "price_pkr",
  "published",
  "created_at"
 ],
 "notifications": [
  "id",
  "audience",
  "user_id",
  "type",
  "title",
  "body",
  "is_read",
  "created_at"
 ],
 "order_intents": [
  "id",
  "vendor_id",
  "customer_id",
  "customer_name",
  "customer_phone",
  "delivery_address",
  "instructions",
  "payment_method",
  "items_json",
  "items_total_pkr",
  "delivery_fee_pkr",
  "grand_total_pkr",
  "status",
  "created_at"
 ],
 "uploads": [
  "id",
  "key",
  "owner_id",
  "kind",
  "mime",
  "visibility",
  "size_bytes",
  "created_at"
 ],
 "app_settings": [
  "key",
  "value",
  "updated_at"
 ],
 "throttle_events": [
  "id",
  "kind",
  "ip_hash",
  "created_at"
 ]
};
