-- =========================================================
-- TravLume Connect - Complete Database Schema
-- Run this in your Supabase SQL Editor:
-- https://supabase.com/dashboard/project/ujhuxmfsvfnnmrspgkqc/sql/new
-- =========================================================

-- 1. Create the organizations table for tenant organization profiles
CREATE TABLE IF NOT EXISTS public.organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT,
    role TEXT NOT NULL DEFAULT 'organization',
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Ensure user_id column exists when upgrading existing databases
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Ensure status column exists for tenant suspension tracking
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';

-- Tighten RLS on public.organizations:
-- Block direct anon/client-side mutations and deletes; only server-side service_role
-- bypasses RLS after verifying the Super Admin session.
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all for organizations" ON public.organizations;
DROP POLICY IF EXISTS "Super admin can read organizations" ON public.organizations;
DROP POLICY IF EXISTS "Organizations can read own profile" ON public.organizations;

CREATE POLICY "Super admin can read organizations"
ON public.organizations
FOR SELECT
TO authenticated
USING (
    lower(auth.jwt() ->> 'email') = 'admin@lumeconnect.com'
    AND (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Organizations can read own profile"
ON public.organizations
FOR SELECT
TO authenticated
USING (
    lower(email) = lower(auth.jwt() ->> 'email')
);

REVOKE INSERT, UPDATE, DELETE ON public.organizations FROM anon, authenticated;

-- 2. Create the dedicated login_credentials table for ALL logins (Super Admin & Organizations)
CREATE TABLE IF NOT EXISTS public.login_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'super_admin',
    name TEXT,
    last_login TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Tighten RLS on public.login_credentials:
-- Deny all direct anon/authenticated access; only server-side service_role accesses this table.
ALTER TABLE public.login_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all for login_credentials" ON public.login_credentials;
REVOKE ALL ON public.login_credentials FROM anon, authenticated;

-- 3. Trigger to clean up login_credentials whenever an organization is deleted
CREATE OR REPLACE FUNCTION public.cleanup_login_credentials_on_org_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    DELETE FROM public.login_credentials
    WHERE lower(email) = lower(OLD.email);
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_login_credentials_on_org_delete ON public.organizations;
CREATE TRIGGER trg_cleanup_login_credentials_on_org_delete
AFTER DELETE ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.cleanup_login_credentials_on_org_delete();

-- 4. Seed initial Super Admin credentials
INSERT INTO public.login_credentials (email, password, role, name)
VALUES ('admin@lumeconnect.com', 'admin123', 'super_admin', 'TravLume Super Admin')
ON CONFLICT (email) DO UPDATE
SET password = EXCLUDED.password, last_login = now();

-- =========================================================
-- 5. Ticket 1.4: Employee Profile & Organization Management
-- =========================================================

-- 5.1 Organization Settings columns
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS logo_url TEXT,
    ADD COLUMN IF NOT EXISTS allowed_domains TEXT[] DEFAULT '{}';

-- 5.2 Employee / Member Profiles table
CREATE TABLE IF NOT EXISTS public.organization_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    email TEXT NOT NULL,
    display_name TEXT,
    job_title TEXT,
    phone TEXT,
    avatar_url TEXT,
    presence_status TEXT NOT NULL DEFAULT 'available'
        CHECK (presence_status IN ('available', 'busy', 'in_meeting', 'offline')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'invited', 'deactivated')),
    role TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('org_admin', 'manager', 'member')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT uq_organization_members_org_email UNIQUE (organization_id, email)
);

-- Ensure columns exist when upgrading existing organization_members tables
ALTER TABLE public.organization_members
    ADD COLUMN IF NOT EXISTS display_name TEXT,
    ADD COLUMN IF NOT EXISTS job_title TEXT,
    ADD COLUMN IF NOT EXISTS phone TEXT,
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS presence_status TEXT NOT NULL DEFAULT 'available',
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member';

CREATE INDEX IF NOT EXISTS idx_organization_members_org_id ON public.organization_members(organization_id);
CREATE INDEX IF NOT EXISTS idx_organization_members_user_id ON public.organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_organization_members_email ON public.organization_members(email);
CREATE INDEX IF NOT EXISTS idx_organization_members_role_status ON public.organization_members(organization_id, role, status);

-- 5.3 Supabase Storage Buckets (avatars and org-assets)
-- file_size_limit: 5242880 bytes (5MB)
-- allowed_mime_types: ARRAY['image/png', 'image/jpeg', 'image/webp']
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES
            ('avatars', 'avatars', true, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp']),
            ('org-assets', 'org-assets', true, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp'])
        ON CONFLICT (id) DO UPDATE SET
            public = EXCLUDED.public,
            file_size_limit = EXCLUDED.file_size_limit,
            allowed_mime_types = EXCLUDED.allowed_mime_types;
    END IF;
END
$$;

-- Storage RLS Policies for avatars and org-assets
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

        DROP POLICY IF EXISTS "Public can view avatars and org-assets" ON storage.objects;
        CREATE POLICY "Public can view avatars and org-assets"
        ON storage.objects FOR SELECT
        USING (bucket_id IN ('avatars', 'org-assets'));

        DROP POLICY IF EXISTS "Authenticated users can upload avatars" ON storage.objects;
        CREATE POLICY "Authenticated users can upload avatars"
        ON storage.objects FOR INSERT
        TO authenticated
        WITH CHECK (
            bucket_id = 'avatars'
            AND (
                LOWER(storage.extension(name)) IN ('png', 'jpg', 'jpeg', 'webp')
            )
        );

        DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
        CREATE POLICY "Users can update own avatar"
        ON storage.objects FOR UPDATE
        TO authenticated
        USING (bucket_id = 'avatars');

        DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;
        CREATE POLICY "Users can delete own avatar"
        ON storage.objects FOR DELETE
        TO authenticated
        USING (bucket_id = 'avatars');

        DROP POLICY IF EXISTS "Org admins can manage org assets" ON storage.objects;
        CREATE POLICY "Org admins can manage org assets"
        ON storage.objects FOR ALL
        TO authenticated
        USING (
            bucket_id = 'org-assets'
            AND (
                EXISTS (
                    SELECT 1 FROM public.organization_members om
                    WHERE om.user_id = auth.uid()
                      AND om.role = 'org_admin'
                      AND om.status = 'active'
                )
                OR EXISTS (
                    SELECT 1 FROM public.organizations o
                    WHERE o.user_id = auth.uid()
                       OR lower(o.email) = lower(auth.jwt() ->> 'email')
                )
                OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
            )
        );
    END IF;
END
$$;

-- 5.4 Table RLS Policies for public.organization_members & public.organizations
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view same-org members" ON public.organization_members;
DROP POLICY IF EXISTS "Users can update own profile fields" ON public.organization_members;
DROP POLICY IF EXISTS "Org admins can manage members" ON public.organization_members;

-- Org members can view colleague profiles in their own organization
CREATE POLICY "Members can view same-org members"
ON public.organization_members
FOR SELECT
TO authenticated
USING (
    organization_id IN (
        SELECT om.organization_id FROM public.organization_members om WHERE om.user_id = auth.uid()
        UNION
        SELECT o.id FROM public.organizations o WHERE o.user_id = auth.uid() OR lower(o.email) = lower(auth.jwt() ->> 'email')
    )
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

-- Users can update their own profile fields (excluding role and status via trigger)
CREATE POLICY "Users can update own profile fields"
ON public.organization_members
FOR UPDATE
TO authenticated
USING (user_id = auth.uid() OR lower(email) = lower(auth.jwt() ->> 'email'))
WITH CHECK (user_id = auth.uid() OR lower(email) = lower(auth.jwt() ->> 'email'));

-- Organization Admins can manage all members (insert, update, delete) in their organization
CREATE POLICY "Org admins can manage members"
ON public.organization_members
FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.organization_members admin_om
        WHERE admin_om.user_id = auth.uid()
          AND admin_om.organization_id = organization_members.organization_id
          AND admin_om.role = 'org_admin'
          AND admin_om.status = 'active'
    )
    OR EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = organization_members.organization_id
          AND (o.user_id = auth.uid() OR lower(o.email) = lower(auth.jwt() ->> 'email'))
    )
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

-- Org Admins can update organization settings (name, logo_url, allowed_domains)
DROP POLICY IF EXISTS "Org admins can update organization settings" ON public.organizations;
CREATE POLICY "Org admins can update organization settings"
ON public.organizations
FOR UPDATE
TO authenticated
USING (
    id IN (
        SELECT om.organization_id FROM public.organization_members om
        WHERE om.user_id = auth.uid() AND om.role = 'org_admin' AND om.status = 'active'
    )
    OR user_id = auth.uid()
    OR lower(email) = lower(auth.jwt() ->> 'email')
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
)
WITH CHECK (
    id IN (
        SELECT om.organization_id FROM public.organization_members om
        WHERE om.user_id = auth.uid() AND om.role = 'org_admin' AND om.status = 'active'
    )
    OR user_id = auth.uid()
    OR lower(email) = lower(auth.jwt() ->> 'email')
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

-- Trigger: enforce that only org_admin can update role and status on organization_members
CREATE OR REPLACE FUNCTION public.check_member_profile_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    caller_is_admin BOOLEAN := false;
BEGIN
    -- Check if caller is super_admin, organization owner, or active org_admin
    IF (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin' THEN
        caller_is_admin := true;
    ELSIF EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.id = OLD.organization_id
          AND (o.user_id = auth.uid() OR lower(o.email) = lower(auth.jwt() ->> 'email'))
    ) THEN
        caller_is_admin := true;
    ELSIF EXISTS (
        SELECT 1 FROM public.organization_members om
        WHERE om.organization_id = OLD.organization_id
          AND om.user_id = auth.uid()
          AND om.role = 'org_admin'
          AND om.status = 'active'
    ) THEN
        caller_is_admin := true;
    END IF;

    -- If not admin, restrict changes to profile fields only
    IF NOT caller_is_admin THEN
        IF NEW.role IS DISTINCT FROM OLD.role THEN
            RAISE EXCEPTION 'Forbidden: Only organization administrators can modify member roles.';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION 'Forbidden: Only organization administrators can modify member status.';
        END IF;
        IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
            RAISE EXCEPTION 'Forbidden: Organization ID cannot be modified.';
        END IF;
    END IF;

    NEW.updated_at := timezone('utc'::text, now());
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_member_profile_update ON public.organization_members;
CREATE TRIGGER trg_check_member_profile_update
BEFORE UPDATE ON public.organization_members
FOR EACH ROW
EXECUTE FUNCTION public.check_member_profile_update();

-- =========================================================
-- 6. Story 1.2: Workspace Live Presence Tracking & RLS
-- =========================================================
CREATE TABLE IF NOT EXISTS public.user_presence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    display_name TEXT,
    role TEXT NOT NULL DEFAULT 'member',
    presence_status TEXT NOT NULL DEFAULT 'available'
        CHECK (presence_status IN ('available', 'busy', 'in_meeting', 'offline')),
    last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    UNIQUE (organization_id, user_id)
);

-- Ensure presence columns exist when upgrading existing user_presence tables
ALTER TABLE public.user_presence
    ADD COLUMN IF NOT EXISTS presence_status TEXT NOT NULL DEFAULT 'available';
ALTER TABLE public.user_presence
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now());

-- Helper to resolve the authenticated caller's organization_id without recursive RLS
CREATE OR REPLACE FUNCTION public.current_user_organization_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (
            SELECT up.organization_id
            FROM public.user_presence up
            WHERE up.user_id = auth.uid()
            ORDER BY up.last_seen_at DESC
            LIMIT 1
        ),
        (
            SELECT o.id
            FROM public.organizations o
            WHERE o.user_id = auth.uid()
               OR lower(o.email) = lower(auth.jwt() ->> 'email')
            LIMIT 1
        ),
        NULLIF(auth.jwt() -> 'user_metadata' ->> 'organization_id', '')::UUID
    );
$$;

ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Org members can view same-org presence" ON public.user_presence;
DROP POLICY IF EXISTS "Users can insert own org presence" ON public.user_presence;
DROP POLICY IF EXISTS "Users can update own presence" ON public.user_presence;

-- Strict tenant isolation: Org A can never see Org B
CREATE POLICY "Org members can view same-org presence"
ON public.user_presence
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
);

-- Users can register only their own presence row within their verified organization
CREATE POLICY "Users can insert own org presence"
ON public.user_presence
FOR INSERT
TO authenticated
WITH CHECK (
    user_id = auth.uid()
    AND organization_id = public.current_user_organization_id()
);

-- Users can only update their own presence_status and last_seen_at
CREATE POLICY "Users can update own presence"
ON public.user_presence
FOR UPDATE
TO authenticated
USING (
    user_id = auth.uid()
    AND organization_id = public.current_user_organization_id()
)
WITH CHECK (
    user_id = auth.uid()
    AND organization_id = public.current_user_organization_id()
);

REVOKE ALL ON public.user_presence FROM anon;
REVOKE ALL ON public.user_presence FROM authenticated;
GRANT SELECT, INSERT ON public.user_presence TO authenticated;
GRANT UPDATE (presence_status, last_seen_at) ON public.user_presence TO authenticated;

-- Enable Supabase Realtime postgres_changes on user_presence when publication exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'user_presence'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.user_presence;
        END IF;
    END IF;
END
$$;
