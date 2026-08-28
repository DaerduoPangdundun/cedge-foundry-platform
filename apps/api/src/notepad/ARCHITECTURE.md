# Notepad API architecture

The Notepad API is split by runtime responsibility. Source files do not belong
at the feature root.

- `collaboration/` owns session capabilities, Hocuspocus lifecycle, WebSocket
  attachment, and projection between Yjs state and project resources.
- `collaboration/persistence/` owns durable collaboration state. PostgreSQL is
  the production authority; the confined file store supports local operation.
- `collaboration/redis/` owns the official Hocuspocus Redis fan-out adapter.
- `documents/` owns server-side document interchange routes such as DOCX.

Dependency direction is inward from HTTP and runtime composition into these
domains. Collaboration may use shared Notepad contracts and the Notepad runtime,
but it must not depend on Notepad AI or Agent Lite. Notepad AI may depend on the
document contract but must communicate through proposal boundaries rather than
owning editor or collaboration state.

Authorization is resolved at the HTTP boundary and carried into short-lived,
signed collaboration capabilities. The project bridge must preserve the signed
actor, group membership, tenant scope, and explicit project-manage elevation; it
must never substitute a service identity for the user.
