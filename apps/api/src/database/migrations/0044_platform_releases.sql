-- Versões do instalador enviadas pelo painel do sistema. O arquivo fica no disco do servidor do site.
CREATE TABLE platform_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version varchar(40) NOT NULL,
  notes text NOT NULL DEFAULT '',
  file_name varchar(200) NOT NULL,
  size_bytes bigint NOT NULL,
  sha256 char(64) NOT NULL,
  storage_key varchar(200) NOT NULL,
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_releases_size_ck CHECK (size_bytes > 0),
  CONSTRAINT platform_releases_sha_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT platform_releases_key_ck CHECK (storage_key ~ '^[A-Za-z0-9._-]+$')
);

CREATE UNIQUE INDEX platform_releases_version_uq ON platform_releases (version);
CREATE UNIQUE INDEX platform_releases_published_uq ON platform_releases ((true)) WHERE published;

ALTER TABLE platform_releases ENABLE ROW LEVEL SECURITY;
