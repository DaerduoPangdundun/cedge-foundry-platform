#!/bin/sh
set -eu

fatal() {
  printf 'foundry pgBackRest configuration error: %s\n' "$1" >&2
  exit 1
}

require_token() {
  token_name=$1
  token_value=$2
  case "$token_value" in
    ""|*[!A-Za-z0-9._+/=-]*) fatal "$token_name contains unsupported characters" ;;
  esac
}

require_lower_token() {
  token_name=$1
  token_value=$2
  case "$token_value" in
    ""|*[!a-z0-9.-]*) fatal "$token_name must contain only lowercase letters, digits, dots, or hyphens" ;;
  esac
}

require_identifier() {
  identifier_name=$1
  identifier_value=$2
  case "$identifier_value" in
    ""|[0-9]*|*[!A-Za-z0-9_$]*) fatal "$identifier_name must be a safe PostgreSQL identifier" ;;
  esac
}

require_integer() {
  token_name=$1
  token_value=$2
  token_min=$3
  token_max=$4
  case "$token_value" in ""|*[!0-9]*) fatal "$token_name must be an integer" ;; esac
  [ "$token_value" -ge "$token_min" ] && [ "$token_value" -le "$token_max" ] \
    || fatal "$token_name must be between $token_min and $token_max"
}

read_secret() {
  secret_name=$1
  secret_path=$2
  [ -f "$secret_path" ] || fatal "$secret_name file is missing"
  [ "$(wc -l < "$secret_path" | tr -d ' ')" -eq 0 ] || fatal "$secret_name must be a single line without a trailing newline"
  secret_value=$(dd if="$secret_path" bs=4096 count=1 2>/dev/null)
  [ -n "$secret_value" ] || fatal "$secret_name is empty"
  require_token "$secret_name" "$secret_value"
  printf '%s' "$secret_value"
}

if [ "${PLATFORM_POSTGRES_PITR_ENABLED:-false}" != "true" ]; then
  exec /usr/local/bin/docker-entrypoint.sh "$@"
fi

stanza=${PLATFORM_POSTGRES_PITR_STANZA:-foundry-platform}
source_id=${PLATFORM_POSTGRES_PITR_SOURCE_ID:-}
bucket=${PLATFORM_POSTGRES_PITR_S3_BUCKET:-}
region=${PLATFORM_POSTGRES_PITR_S3_REGION:-}
endpoint=${PLATFORM_POSTGRES_PITR_S3_ENDPOINT:-}
uri_style=${PLATFORM_POSTGRES_PITR_S3_URI_STYLE:-host}
retention_full=${PLATFORM_POSTGRES_PITR_RETENTION_FULL:-7}
retention_diff=${PLATFORM_POSTGRES_PITR_RETENTION_DIFF:-14}
retention_history=${PLATFORM_POSTGRES_PITR_RETENTION_HISTORY_DAYS:-30}
process_max=${PLATFORM_POSTGRES_PITR_PROCESS_MAX:-2}
pg_path=${PGDATA:-/var/lib/postgresql/18/docker}
pg_user=${POSTGRES_USER:-postgres}
spool_path=/var/spool/pgbackrest
log_path=/var/log/pgbackrest
config_path=/etc/pgbackrest/pgbackrest.conf

require_lower_token "PLATFORM_POSTGRES_PITR_STANZA" "$stanza"
require_lower_token "PLATFORM_POSTGRES_PITR_SOURCE_ID" "$source_id"
require_lower_token "PLATFORM_POSTGRES_PITR_S3_BUCKET" "$bucket"
require_lower_token "PLATFORM_POSTGRES_PITR_S3_REGION" "$region"
require_identifier "POSTGRES_USER" "$pg_user"
case "$endpoint" in ""|*[!A-Za-z0-9.-]*) fatal "PLATFORM_POSTGRES_PITR_S3_ENDPOINT must be a TLS host without a scheme or path" ;; esac
case "$uri_style" in host|path) ;; *) fatal "PLATFORM_POSTGRES_PITR_S3_URI_STYLE must be host or path" ;; esac
case "$pg_path" in /*) ;; *) fatal "PGDATA must be an absolute path" ;; esac
case "$pg_path" in *[!A-Za-z0-9_./-]*) fatal "PGDATA contains unsupported characters" ;; esac
require_integer "PLATFORM_POSTGRES_PITR_RETENTION_FULL" "$retention_full" 2 64
require_integer "PLATFORM_POSTGRES_PITR_RETENTION_DIFF" "$retention_diff" 2 128
require_integer "PLATFORM_POSTGRES_PITR_RETENTION_HISTORY_DAYS" "$retention_history" 1 3650
require_integer "PLATFORM_POSTGRES_PITR_PROCESS_MAX" "$process_max" 1 32

s3_key=$(read_secret "pgBackRest S3 key" /run/secrets/platform_pgbackrest_s3_key)
s3_key_secret=$(read_secret "pgBackRest S3 key secret" /run/secrets/platform_pgbackrest_s3_key_secret)
cipher_pass=$(read_secret "pgBackRest cipher pass" /run/secrets/platform_pgbackrest_cipher_pass)
[ "${#cipher_pass}" -ge 32 ] || fatal "pgBackRest cipher pass must contain at least 32 characters"

mkdir -p /etc/pgbackrest "$spool_path" "$log_path"
chown postgres:postgres /etc/pgbackrest "$spool_path" "$log_path"
chmod 0750 /etc/pgbackrest "$spool_path" "$log_path"
install -d -o postgres -g postgres -m 0700 "$pg_path"
umask 077
{
  printf '[%s]\n' "$stanza"
  printf 'pg1-path=%s\n' "$pg_path"
  printf 'pg1-user=%s\n' "$pg_user"
  printf '\n[global]\n'
  printf 'repo1-type=s3\n'
  printf 'repo1-path=/foundry/postgres-pitr/%s\n' "$source_id"
  printf 'repo1-s3-bucket=%s\n' "$bucket"
  printf 'repo1-s3-endpoint=%s\n' "$endpoint"
  printf 'repo1-s3-region=%s\n' "$region"
  printf 'repo1-s3-uri-style=%s\n' "$uri_style"
  printf 'repo1-s3-key-type=shared\n'
  printf 'repo1-s3-key=%s\n' "$s3_key"
  printf 'repo1-s3-key-secret=%s\n' "$s3_key_secret"
  printf 'repo1-storage-verify-tls=y\n'
  printf 'repo1-cipher-type=aes-256-cbc\n'
  printf 'repo1-cipher-pass=%s\n' "$cipher_pass"
  printf 'repo1-bundle=y\n'
  printf 'repo1-block=y\n'
  printf 'repo1-retention-full=%s\n' "$retention_full"
  printf 'repo1-retention-diff=%s\n' "$retention_diff"
  printf 'repo1-retention-archive-type=full\n'
  printf 'repo1-retention-archive=%s\n' "$retention_full"
  printf 'repo1-retention-history=%s\n' "$retention_history"
  printf 'archive-async=y\n'
  printf 'spool-path=%s\n' "$spool_path"
  printf 'log-path=%s\n' "$log_path"
  printf 'process-max=%s\n' "$process_max"
  printf 'start-fast=y\n'
  printf '\n[global:archive-push]\n'
  printf 'compress-level=3\n'
} > "$config_path"
chown postgres:postgres "$config_path"
chmod 0600 "$config_path"
unset s3_key s3_key_secret cipher_pass secret_value

if [ "${1:-}" = "pgbackrest" ] && [ "$(id -u)" = "0" ]; then
  exec su-exec postgres "$@"
fi
if [ "${1:-}" = "postgres" ]; then
  [ -s "$pg_path/PG_VERSION" ] \
    || fatal "PITR activation requires an initialized PostgreSQL data directory; initialize PostgreSQL first, then run the controlled PITR activation"
  su-exec postgres pgbackrest --stanza="$stanza" --no-online --log-level-console=info stanza-create
fi
exec /usr/local/bin/docker-entrypoint.sh "$@"
