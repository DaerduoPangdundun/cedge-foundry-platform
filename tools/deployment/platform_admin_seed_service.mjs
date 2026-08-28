export async function seedPlatformAdminRecord(client, input) {
  await client.query("begin");
  try {
    await client.query(
      "select set_config('foundry.organization_id', $1, false), set_config('foundry.space_id', $2, false)",
      [input.organizationId, input.spaceId]
    );
    const existingResult = await client.query(
      `select user_id
       from platform_auth_users
       where organization_id = $1 and username_normalized = $2
       limit 1`,
      [input.organizationId, input.usernameNormalized]
    );
    const upsertResult = await client.query(
      `insert into platform_auth_users
         (user_id, username, username_normalized, email, email_normalized, display_name,
          password_hash, password_algorithm, password_updated_at, status, roles,
          permissions, realm_id, organization_id, default_space_id, external_identities,
          created_at, updated_at)
       values
         ($1, $2, $3, $4, $5, $6,
           $7, $8, $9, 'active', array['platform-admin']::text[],
           array[]::text[], $10, $11, $12, '[]'::jsonb,
          $13, $13)
       on conflict (organization_id, username_normalized) do update set
          email = excluded.email,
          email_normalized = excluded.email_normalized,
          display_name = excluded.display_name,
          password_hash = excluded.password_hash,
          password_algorithm = excluded.password_algorithm,
          password_updated_at = excluded.password_updated_at,
          status = 'active',
           roles = array(select distinct unnest(array_remove(array_remove(platform_auth_users.roles, 'admin'), 'operator') || excluded.roles)),
           permissions = array(select distinct unnest(array_remove(platform_auth_users.permissions, 'platform.admin') || excluded.permissions)),
          realm_id = excluded.realm_id,
          organization_id = excluded.organization_id,
          default_space_id = excluded.default_space_id,
          updated_at = excluded.updated_at,
          disabled_at = null
       returning user_id`,
      [
        input.userId,
        input.username,
        input.usernameNormalized,
        input.email,
        input.emailNormalized,
        input.displayName,
        input.passwordHash,
        input.passwordAlgorithm,
        input.now,
        input.realmId,
        input.organizationId,
        input.spaceId,
        input.now
      ]
    );
    const persistedUserId = upsertResult.rows[0]?.user_id ?? input.userId;
    const created = existingResult.rowCount === 0;
    let revokedSessions = 0;
    if (!created) {
      const revokeResult = await client.query(
        `update platform_auth_sessions
         set revoked_at = now(), revoked_reason = 'password_reset'
         where user_id = $1 and revoked_at is null`,
        [persistedUserId]
      );
      revokedSessions = revokeResult.rowCount ?? 0;
    }
    await client.query(
      `insert into platform_auth_events
         (event_type, user_id, organization_id, space_id, payload)
       values
         ($1, $2, $3, $4, $5::jsonb)`,
      [
        created ? "auth.platform_admin_seeded" : "auth.password_reset",
        persistedUserId,
        input.organizationId,
        input.spaceId,
        JSON.stringify({
          source: "seed_platform_admin",
          username: input.username,
          displayName: input.displayName,
          emailConfigured: Boolean(input.email),
          revokedSessions
        })
      ]
    );
    await client.query("commit");
    return { created, persistedUserId, revokedSessions };
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}
