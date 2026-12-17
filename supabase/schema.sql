-- =========================================================
-- Lume Connect - Complete Database Schema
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
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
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
-- Note: On hosted Supabase, storage.objects is owned by supabase_storage_admin,
-- so ALTER TABLE / POLICY statements on storage.objects may raise 42501 (insufficient_privilege)
-- when run as postgres in the SQL Editor. RLS on storage.objects is enabled by default, and
-- public buckets + service_role uploads work without recreating these policies.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        BEGIN
            ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
        EXCEPTION
            WHEN insufficient_privilege THEN
                RAISE NOTICE 'Skipping ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY (not owner).';
        END;

        BEGIN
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
        EXCEPTION
            WHEN insufficient_privilege THEN
                RAISE NOTICE 'Skipping storage.objects policies (not owner; manage via Storage -> Policies in Dashboard if needed).';
        END;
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
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;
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
            SELECT om.organization_id
            FROM public.organization_members om
            WHERE om.user_id = auth.uid()
               OR lower(om.email) = lower(auth.jwt() ->> 'email')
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

-- =========================================================
-- 7. Ticket 1.1.6: Organization Tasks (Kanban) & Real-Time Chat
-- =========================================================

-- Helper to resolve the authenticated caller's organization_members.id
CREATE OR REPLACE FUNCTION public.current_user_member_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT om.id
    FROM public.organization_members om
    WHERE om.user_id = auth.uid()
       OR lower(om.email) = lower(auth.jwt() ->> 'email')
    LIMIT 1;
$$;

-- 7.1 Organization Kanban Tasks
CREATE TABLE IF NOT EXISTS public.organization_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    ticket_code TEXT,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'todo'
        CHECK (status IN ('not_started', 'todo', 'in_progress', 'in_review', 'completed')),
    priority TEXT NOT NULL DEFAULT 'Medium'
        CHECK (priority IN ('Low', 'Medium', 'High')),
    assignee_id UUID REFERENCES public.organization_members(id) ON DELETE SET NULL,
    assignee_name TEXT,
    due_date TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    subtasks JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by UUID,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.organization_tasks
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_organization_tasks_org_status_pos
    ON public.organization_tasks(organization_id, status, position);
CREATE INDEX IF NOT EXISTS idx_organization_tasks_org_assignee
    ON public.organization_tasks(organization_id, assignee_id);

ALTER TABLE public.organization_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Org members can view same-org tasks" ON public.organization_tasks;
DROP POLICY IF EXISTS "Org members can insert same-org tasks" ON public.organization_tasks;
DROP POLICY IF EXISTS "Org members can update same-org tasks" ON public.organization_tasks;
DROP POLICY IF EXISTS "Org members can delete same-org tasks" ON public.organization_tasks;

CREATE POLICY "Org members can view same-org tasks"
ON public.organization_tasks
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can insert same-org tasks"
ON public.organization_tasks
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can update same-org tasks"
ON public.organization_tasks
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can delete same-org tasks"
ON public.organization_tasks
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_tasks TO authenticated;

-- 7.2 Chat Channels (Group Channels & 1-on-1 Direct Chats)
CREATE TABLE IF NOT EXISTS public.chat_channels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name TEXT,
    description TEXT,
    type TEXT NOT NULL DEFAULT 'group'
        CHECK (type IN ('group', 'direct')),
    direct_key TEXT,
    created_by UUID,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_chat_channels_org_direct_key UNIQUE (organization_id, direct_key)
);

ALTER TABLE public.chat_channels
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_chat_channels_org_updated
    ON public.chat_channels(organization_id, updated_at DESC);

ALTER TABLE public.chat_channels ENABLE ROW LEVEL SECURITY;

-- 7.3 Chat Channel Members
CREATE TABLE IF NOT EXISTS public.chat_channel_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_chat_channel_members UNIQUE (channel_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_channel_members_channel
    ON public.chat_channel_members(channel_id);
CREATE INDEX IF NOT EXISTS idx_chat_channel_members_member
    ON public.chat_channel_members(member_id);

ALTER TABLE public.chat_channel_members ENABLE ROW LEVEL SECURITY;

-- 7.4 Chat Messages
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    sender_id UUID REFERENCES public.organization_members(id) ON DELETE SET NULL,
    sender_name TEXT,
    sender_avatar TEXT,
    content TEXT NOT NULL DEFAULT '',
    attachment_url TEXT,
    attachment_path TEXT,
    attachment_name TEXT,
    attachment_size BIGINT,
    attachment_type TEXT,
    reply_to_id UUID REFERENCES public.chat_messages(id) ON DELETE SET NULL,
    edited_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.chat_messages
    ALTER COLUMN content SET DEFAULT '';

ALTER TABLE public.chat_messages
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS attachment_url TEXT,
    ADD COLUMN IF NOT EXISTS attachment_path TEXT,
    ADD COLUMN IF NOT EXISTS attachment_name TEXT,
    ADD COLUMN IF NOT EXISTS attachment_size BIGINT,
    ADD COLUMN IF NOT EXISTS attachment_type TEXT;

ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created
    ON public.chat_messages(channel_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_org_id
    ON public.chat_messages(organization_id);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- 7.5 Chat Message Reactions
CREATE TABLE IF NOT EXISTS public.chat_message_reactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_chat_message_reactions UNIQUE (message_id, member_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_message
    ON public.chat_message_reactions(message_id);

ALTER TABLE public.chat_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_message_reactions REPLICA IDENTITY FULL;

-- 7.6 Chat Read Receipts
CREATE TABLE IF NOT EXISTS public.chat_read_receipts (
    channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    last_read_message_id UUID,
    last_read_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    PRIMARY KEY (channel_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_read_receipts_channel
    ON public.chat_read_receipts(channel_id);

ALTER TABLE public.chat_read_receipts ENABLE ROW LEVEL SECURITY;

-- Chat RLS Policies (Tenant & Membership Isolated)
DROP POLICY IF EXISTS "Org members can view org chat channels" ON public.chat_channels;
DROP POLICY IF EXISTS "Org members can create org chat channels" ON public.chat_channels;
DROP POLICY IF EXISTS "Org members can update org chat channels" ON public.chat_channels;

CREATE POLICY "Org members can view org chat channels"
ON public.chat_channels
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        EXISTS (
            SELECT 1 FROM public.chat_channel_members ccm
            WHERE ccm.channel_id = chat_channels.id
              AND ccm.member_id = public.current_user_member_id()
        )
        OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
    )
);

CREATE POLICY "Org members can create org chat channels"
ON public.chat_channels
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
);

CREATE POLICY "Org members can update org chat channels"
ON public.chat_channels
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
);

DROP POLICY IF EXISTS "Channel members can view memberships" ON public.chat_channel_members;
DROP POLICY IF EXISTS "Org members can add channel members" ON public.chat_channel_members;

CREATE POLICY "Channel members can view memberships"
ON public.chat_channel_members
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.chat_channels ch
        WHERE ch.id = chat_channel_members.channel_id
          AND ch.organization_id = public.current_user_organization_id()
    )
);

CREATE POLICY "Org members can add channel members"
ON public.chat_channel_members
FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.chat_channels ch
        WHERE ch.id = chat_channel_members.channel_id
          AND ch.organization_id = public.current_user_organization_id()
    )
);

DROP POLICY IF EXISTS "Channel members can view messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Channel members can send messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Senders can edit or delete own messages" ON public.chat_messages;

CREATE POLICY "Channel members can view messages"
ON public.chat_messages
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND EXISTS (
        SELECT 1 FROM public.chat_channel_members ccm
        WHERE ccm.channel_id = chat_messages.channel_id
          AND ccm.member_id = public.current_user_member_id()
    )
);

CREATE POLICY "Channel members can send messages"
ON public.chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND EXISTS (
        SELECT 1 FROM public.chat_channel_members ccm
        WHERE ccm.channel_id = chat_messages.channel_id
          AND ccm.member_id = public.current_user_member_id()
    )
);

CREATE POLICY "Senders can edit or delete own messages"
ON public.chat_messages
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND sender_id = public.current_user_member_id()
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND sender_id = public.current_user_member_id()
);

DROP POLICY IF EXISTS "Channel members can view reactions" ON public.chat_message_reactions;
DROP POLICY IF EXISTS "Channel members can react to messages" ON public.chat_message_reactions;
DROP POLICY IF EXISTS "Members can remove own reactions" ON public.chat_message_reactions;

CREATE POLICY "Channel members can view reactions"
ON public.chat_message_reactions
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.chat_messages msg
        JOIN public.chat_channel_members ccm ON ccm.channel_id = msg.channel_id
        WHERE msg.id = chat_message_reactions.message_id
          AND msg.organization_id = public.current_user_organization_id()
          AND ccm.member_id = public.current_user_member_id()
    )
);

CREATE POLICY "Channel members can react to messages"
ON public.chat_message_reactions
FOR INSERT
TO authenticated
WITH CHECK (
    member_id = public.current_user_member_id()
    AND EXISTS (
        SELECT 1 FROM public.chat_messages msg
        JOIN public.chat_channel_members ccm ON ccm.channel_id = msg.channel_id
        WHERE msg.id = chat_message_reactions.message_id
          AND msg.organization_id = public.current_user_organization_id()
          AND ccm.member_id = public.current_user_member_id()
    )
);

CREATE POLICY "Members can remove own reactions"
ON public.chat_message_reactions
FOR DELETE
TO authenticated
USING (
    member_id = public.current_user_member_id()
);

DROP POLICY IF EXISTS "Channel members can view read receipts" ON public.chat_read_receipts;
DROP POLICY IF EXISTS "Members can upsert own read receipts" ON public.chat_read_receipts;
DROP POLICY IF EXISTS "Members can update own read receipts" ON public.chat_read_receipts;

CREATE POLICY "Channel members can view read receipts"
ON public.chat_read_receipts
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.chat_channels ch
        WHERE ch.id = chat_read_receipts.channel_id
          AND ch.organization_id = public.current_user_organization_id()
    )
);

CREATE POLICY "Members can upsert own read receipts"
ON public.chat_read_receipts
FOR INSERT
TO authenticated
WITH CHECK (
    member_id = public.current_user_member_id()
);

CREATE POLICY "Members can update own read receipts"
ON public.chat_read_receipts
FOR UPDATE
TO authenticated
USING (
    member_id = public.current_user_member_id()
)
WITH CHECK (
    member_id = public.current_user_member_id()
);

-- 7.7 Chat Attachments Storage Bucket (chat-attachments)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit)
        VALUES ('chat-attachments', 'chat-attachments', false, 26214400)
        ON CONFLICT (id) DO UPDATE SET
            public = EXCLUDED.public,
            file_size_limit = EXCLUDED.file_size_limit;
    END IF;
END
$$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        BEGIN
            DROP POLICY IF EXISTS "Org members can view chat attachments" ON storage.objects;
            CREATE POLICY "Org members can view chat attachments"
            ON storage.objects FOR SELECT
            TO authenticated
            USING (
                bucket_id = 'chat-attachments'
                AND split_part(name, '/', 1) = public.current_user_organization_id()::text
            );

            DROP POLICY IF EXISTS "Org members can upload chat attachments" ON storage.objects;
            CREATE POLICY "Org members can upload chat attachments"
            ON storage.objects FOR INSERT
            TO authenticated
            WITH CHECK (
                bucket_id = 'chat-attachments'
                AND split_part(name, '/', 1) = public.current_user_organization_id()::text
            );

            DROP POLICY IF EXISTS "Org members can delete own org chat attachments" ON storage.objects;
            CREATE POLICY "Org members can delete own org chat attachments"
            ON storage.objects FOR DELETE
            TO authenticated
            USING (
                bucket_id = 'chat-attachments'
                AND split_part(name, '/', 1) = public.current_user_organization_id()::text
            );
        EXCEPTION
            WHEN insufficient_privilege THEN
                RAISE NOTICE 'Skipping storage.objects policies for chat-attachments (not owner).';
        END;
    END IF;
END
$$;

GRANT SELECT, INSERT, UPDATE ON public.chat_channels TO authenticated;
GRANT SELECT, INSERT ON public.chat_channel_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.chat_messages TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_message_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.chat_read_receipts TO authenticated;

-- Enable Supabase Realtime for Tasks and Chat tables
DO $$
DECLARE
    tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY ARRAY[
            'organization_tasks',
            'chat_channels',
            'chat_messages',
            'chat_message_reactions',
            'chat_read_receipts'
        ]
        LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END
$$;

-- =========================================================
-- 8. Ticket 1.1.10: Shared Organization Calendar & Meeting Scheduling
-- =========================================================

-- 8.1 Organization Events
CREATE TABLE IF NOT EXISTS public.organization_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    created_by UUID REFERENCES public.organization_members(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    start_at TIMESTAMP WITH TIME ZONE NOT NULL,
    end_at TIMESTAMP WITH TIME ZONE NOT NULL,
    is_all_day BOOLEAN NOT NULL DEFAULT false,
    meeting_url TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'cancelled')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_organization_events_time_range CHECK (end_at >= start_at)
);

ALTER TABLE public.organization_events
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_organization_events_org_range
    ON public.organization_events(organization_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_organization_events_created_by
    ON public.organization_events(created_by);

ALTER TABLE public.organization_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_events REPLICA IDENTITY FULL;

-- 8.2 Organization Event Attendees
CREATE TABLE IF NOT EXISTS public.organization_event_attendees (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.organization_events(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    rsvp_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (rsvp_status IN ('pending', 'accepted', 'declined', 'tentative')),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_organization_event_attendees UNIQUE (event_id, user_id)
);

ALTER TABLE public.organization_event_attendees
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_organization_event_attendees_event
    ON public.organization_event_attendees(event_id);
CREATE INDEX IF NOT EXISTS idx_organization_event_attendees_org_user
    ON public.organization_event_attendees(organization_id, user_id);

ALTER TABLE public.organization_event_attendees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_event_attendees REPLICA IDENTITY FULL;

-- 8.3 Organization Event Reminders
CREATE TABLE IF NOT EXISTS public.organization_event_reminders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.organization_events(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    remind_at TIMESTAMP WITH TIME ZONE NOT NULL,
    minutes_before INTEGER NOT NULL DEFAULT 15 CHECK (minutes_before >= 0),
    dismissed_at TIMESTAMP WITH TIME ZONE,
    snoozed_until TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uq_organization_event_reminders UNIQUE (event_id, user_id, minutes_before)
);

ALTER TABLE public.organization_event_reminders
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_organization_event_reminders_user_remind
    ON public.organization_event_reminders(organization_id, user_id, remind_at);
CREATE INDEX IF NOT EXISTS idx_organization_event_reminders_event
    ON public.organization_event_reminders(event_id);

ALTER TABLE public.organization_event_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_event_reminders REPLICA IDENTITY FULL;

-- Helper: returns true when caller is an active org_admin for the given organization_id
CREATE OR REPLACE FUNCTION public.is_org_admin_for(org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        EXISTS (
            SELECT 1 FROM public.organization_members admin_om
            WHERE (admin_om.user_id = auth.uid() OR lower(admin_om.email) = lower(auth.jwt() ->> 'email'))
              AND admin_om.organization_id = org_id
              AND admin_om.role = 'org_admin'
              AND admin_om.status = 'active'
        )
        OR EXISTS (
            SELECT 1 FROM public.organizations o
            WHERE o.id = org_id
              AND (o.user_id = auth.uid() OR lower(o.email) = lower(auth.jwt() ->> 'email'))
        )
        OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
    );
$$;

-- RLS Policies for organization_events
DROP POLICY IF EXISTS "Org members can view same-org events" ON public.organization_events;
DROP POLICY IF EXISTS "Org members can create same-org events" ON public.organization_events;
DROP POLICY IF EXISTS "Creators and org admins can update events" ON public.organization_events;
DROP POLICY IF EXISTS "Creators and org admins can delete events" ON public.organization_events;

CREATE POLICY "Org members can view same-org events"
ON public.organization_events
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can create same-org events"
ON public.organization_events
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (created_by IS NULL OR created_by = public.current_user_member_id())
);

CREATE POLICY "Creators and org admins can update events"
ON public.organization_events
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        created_by = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        created_by = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Creators and org admins can delete events"
ON public.organization_events
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        created_by = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

-- RLS Policies for organization_event_attendees
DROP POLICY IF EXISTS "Org members can view same-org attendees" ON public.organization_event_attendees;
DROP POLICY IF EXISTS "Creators and org admins can invite attendees" ON public.organization_event_attendees;
DROP POLICY IF EXISTS "Attendees and creators can update RSVP" ON public.organization_event_attendees;
DROP POLICY IF EXISTS "Creators and org admins can remove attendees" ON public.organization_event_attendees;

CREATE POLICY "Org members can view same-org attendees"
ON public.organization_event_attendees
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Creators and org admins can invite attendees"
ON public.organization_event_attendees
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_attendees.event_id
              AND ev.organization_id = organization_event_attendees.organization_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Attendees and creators can update RSVP"
ON public.organization_event_attendees
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_attendees.event_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_attendees.event_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Creators and org admins can remove attendees"
ON public.organization_event_attendees
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_attendees.event_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
);

-- RLS Policies for organization_event_reminders
DROP POLICY IF EXISTS "Users can view own org reminders" ON public.organization_event_reminders;
DROP POLICY IF EXISTS "Users and creators can insert reminders" ON public.organization_event_reminders;
DROP POLICY IF EXISTS "Users and creators can update reminders" ON public.organization_event_reminders;
DROP POLICY IF EXISTS "Users and creators can delete reminders" ON public.organization_event_reminders;

CREATE POLICY "Users can view own org reminders"
ON public.organization_event_reminders
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Users and creators can insert reminders"
ON public.organization_event_reminders
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_reminders.event_id
              AND ev.organization_id = organization_event_reminders.organization_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Users and creators can update reminders"
ON public.organization_event_reminders
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_reminders.event_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_reminders.event_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Users and creators can delete reminders"
ON public.organization_event_reminders
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        user_id = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_events ev
            WHERE ev.id = organization_event_reminders.event_id
              AND ev.created_by = public.current_user_member_id()
        )
        OR public.is_org_admin_for(organization_id)
    )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_event_attendees TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_event_reminders TO authenticated;

-- Register Calendar tables in supabase_realtime publication
DO $$
DECLARE
    tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY ARRAY[
            'organization_events',
            'organization_event_attendees',
            'organization_event_reminders'
        ]
        LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END
$$;

-- =========================================================
-- 9. Ticket 1.11: Real-Time Workspace Notifications & Activity Feed
-- =========================================================

CREATE TABLE IF NOT EXISTS public.organization_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    actor_id UUID NULL REFERENCES public.organization_members(id) ON DELETE SET NULL,
    type TEXT NOT NULL
        CHECK (type IN ('message', 'mention', 'meeting_invite', 'meeting_reminder', 'task_assigned')),
    title TEXT NOT NULL,
    body TEXT,
    link_url TEXT,
    reference_id UUID NULL,
    read_at TIMESTAMP WITH TIME ZONE NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.organization_notifications
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_organization_notifications_recipient_read_created
    ON public.organization_notifications(recipient_id, read_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organization_notifications_org_created
    ON public.organization_notifications(organization_id, created_at DESC);

ALTER TABLE public.organization_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_notifications REPLICA IDENTITY FULL;

DROP POLICY IF EXISTS "Members can view own org notifications" ON public.organization_notifications;
DROP POLICY IF EXISTS "Members can update own org notifications" ON public.organization_notifications;

CREATE POLICY "Members can view own org notifications"
ON public.organization_notifications
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND recipient_id = public.current_user_member_id()
);

CREATE POLICY "Members can update own org notifications"
ON public.organization_notifications
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND recipient_id = public.current_user_member_id()
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND recipient_id = public.current_user_member_id()
);

GRANT SELECT, UPDATE ON public.organization_notifications TO authenticated;

-- Register organization_notifications in supabase_realtime publication
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'organization_notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.organization_notifications;
        END IF;
    END IF;
END
$$;

-- =========================================================
-- 10. Subscription Plans, Organization Subscriptions & Invoices
-- =========================================================

-- 10.1 Subscription Plans Catalog
CREATE TABLE IF NOT EXISTS public.subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (slug IN ('starter', 'growth', 'enterprise')),
    name TEXT NOT NULL,
    description TEXT,
    monthly_price_cents INTEGER NOT NULL CHECK (monthly_price_cents >= 0),
    annual_price_cents INTEGER NOT NULL CHECK (annual_price_cents >= 0),
    seat_limit INTEGER NOT NULL CHECK (seat_limit > 0),
    features JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Seed canonical Starter, Growth, and Enterprise plans idempotently
INSERT INTO public.subscription_plans (
    slug,
    name,
    description,
    monthly_price_cents,
    annual_price_cents,
    seat_limit,
    features,
    is_active,
    sort_order
)
VALUES
    (
        'starter',
        'Starter',
        'Essential workspace communication & collaboration for small teams.',
        2900,
        29000,
        10,
        '["Up to 10 active or invited seats","Team & direct chat channels","Shared organization calendar","Kanban sprint task board","Standard email support"]'::jsonb,
        true,
        1
    ),
    (
        'growth',
        'Growth',
        'Scaled collaboration, domain policies & RBAC for growing organizations.',
        7900,
        79000,
        50,
        '["Up to 50 active or invited seats","Allowed email domain enforcement","Priority real-time notifications","Role-based access control (Admin, Manager, Member)","Priority support & audit history"]'::jsonb,
        true,
        2
    ),
    (
        'enterprise',
        'Enterprise',
        'High-capacity multi-department deployment with dedicated governance.',
        19900,
        199000,
        250,
        '["Up to 250 active or invited seats","Custom domain & session revocation controls","Dedicated onboarding & SLA guarantee","Invoice & tax ID compliance reporting","24/7 enterprise security support"]'::jsonb,
        true,
        3
    )
ON CONFLICT (slug) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    monthly_price_cents = EXCLUDED.monthly_price_cents,
    annual_price_cents = EXCLUDED.annual_price_cents,
    seat_limit = EXCLUDED.seat_limit,
    features = EXCLUDED.features,
    is_active = EXCLUDED.is_active,
    sort_order = EXCLUDED.sort_order,
    updated_at = timezone('utc'::text, now());

-- 10.2 Organization Subscriptions
CREATE TABLE IF NOT EXISTS public.organization_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
    billing_cycle TEXT NOT NULL DEFAULT 'monthly'
        CHECK (billing_cycle IN ('monthly', 'annual')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'trialing', 'past_due', 'canceled')),
    seat_limit INTEGER NOT NULL CHECK (seat_limit > 0),
    current_period_start TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    current_period_end TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (timezone('utc'::text, now()) + interval '1 month'),
    billing_email TEXT,
    billing_address TEXT,
    tax_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_organization_subscriptions_org_id
    ON public.organization_subscriptions(organization_id);
CREATE INDEX IF NOT EXISTS idx_organization_subscriptions_plan_id
    ON public.organization_subscriptions(plan_id);

-- 10.3 Organization Invoices
CREATE TABLE IF NOT EXISTS public.organization_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES public.organization_subscriptions(id) ON DELETE SET NULL,
    invoice_number TEXT NOT NULL UNIQUE,
    plan_name TEXT NOT NULL,
    billing_cycle TEXT NOT NULL DEFAULT 'monthly'
        CHECK (billing_cycle IN ('monthly', 'annual')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'paid'
        CHECK (status IN ('paid', 'open', 'void', 'uncollectible')),
    period_start TIMESTAMP WITH TIME ZONE NOT NULL,
    period_end TIMESTAMP WITH TIME ZONE NOT NULL,
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    paid_at TIMESTAMP WITH TIME ZONE,
    billing_email TEXT,
    billing_address TEXT,
    tax_id TEXT,
    pdf_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_organization_invoices_org_issued
    ON public.organization_invoices(organization_id, issued_at DESC);

-- 10.4 RLS & Write Lockdown (Block direct client writes; server service_role manages mutations)
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read active plans" ON public.subscription_plans;
CREATE POLICY "Authenticated users can read active plans"
ON public.subscription_plans
FOR SELECT
TO authenticated
USING (
    is_active = true
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

DROP POLICY IF EXISTS "Org admins can view own organization subscription" ON public.organization_subscriptions;
CREATE POLICY "Org admins can view own organization subscription"
ON public.organization_subscriptions
FOR SELECT
TO authenticated
USING (
    public.is_org_admin_for(organization_id)
);

DROP POLICY IF EXISTS "Org admins can view own organization invoices" ON public.organization_invoices;
CREATE POLICY "Org admins can view own organization invoices"
ON public.organization_invoices
FOR SELECT
TO authenticated
USING (
    public.is_org_admin_for(organization_id)
);

REVOKE INSERT, UPDATE, DELETE ON public.subscription_plans FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.organization_subscriptions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.organization_invoices FROM anon, authenticated;

GRANT SELECT ON public.subscription_plans TO authenticated;
GRANT SELECT ON public.organization_subscriptions TO authenticated;
GRANT SELECT ON public.organization_invoices TO authenticated;

-- 10.5 Auto-provision Starter subscription on new organization creation & backfill existing orgs
CREATE OR REPLACE FUNCTION public.provision_default_org_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    starter_plan RECORD;
BEGIN
    SELECT id, seat_limit INTO starter_plan
    FROM public.subscription_plans
    WHERE slug = 'starter'
    LIMIT 1;

    IF starter_plan.id IS NOT NULL THEN
        INSERT INTO public.organization_subscriptions (
            organization_id,
            plan_id,
            billing_cycle,
            status,
            seat_limit,
            current_period_start,
            current_period_end,
            billing_email
        )
        VALUES (
            NEW.id,
            starter_plan.id,
            'monthly',
            'active',
            starter_plan.seat_limit,
            timezone('utc'::text, now()),
            timezone('utc'::text, now()) + interval '1 month',
            NEW.email
        )
        ON CONFLICT (organization_id) DO NOTHING;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_provision_default_org_subscription ON public.organizations;
CREATE TRIGGER trg_provision_default_org_subscription
AFTER INSERT ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.provision_default_org_subscription();

-- Backfill Starter subscriptions for any existing organizations
INSERT INTO public.organization_subscriptions (
    organization_id,
    plan_id,
    billing_cycle,
    status,
    seat_limit,
    current_period_start,
    current_period_end,
    billing_email
)
SELECT
    o.id,
    sp.id,
    'monthly',
    'active',
    sp.seat_limit,
    timezone('utc'::text, now()),
    timezone('utc'::text, now()) + interval '1 month',
    o.email
FROM public.organizations o
CROSS JOIN LATERAL (
    SELECT id, seat_limit
    FROM public.subscription_plans
    WHERE slug = 'starter'
    LIMIT 1
) sp
WHERE o.role <> 'super_admin'
ON CONFLICT (organization_id) DO NOTHING;

-- =========================================================
-- 10B. Instant Video Calls & Scheduled Jitsi Meetings
-- =========================================================

-- Organization Meetings
CREATE TABLE IF NOT EXISTS public.organization_meetings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_id UUID NULL REFERENCES public.organization_events(id) ON DELETE SET NULL,
    channel_id UUID NULL REFERENCES public.chat_channels(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    room_name TEXT NOT NULL UNIQUE,
    meeting_url TEXT NOT NULL,
    meeting_type TEXT NOT NULL DEFAULT 'instant'
        CHECK (meeting_type IN ('instant', 'scheduled')),
    status TEXT NOT NULL DEFAULT 'live'
        CHECK (status IN ('scheduled', 'live', 'ended')),
    created_by UUID NULL REFERENCES public.organization_members(id) ON DELETE SET NULL,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    ended_at TIMESTAMP WITH TIME ZONE NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_organization_meetings_org_status_started
    ON public.organization_meetings(organization_id, status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_organization_meetings_event_id
    ON public.organization_meetings(event_id);
CREATE INDEX IF NOT EXISTS idx_organization_meetings_channel_id
    ON public.organization_meetings(channel_id);

ALTER TABLE public.organization_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_meetings REPLICA IDENTITY FULL;

-- Organization Meeting Participants
CREATE TABLE IF NOT EXISTS public.organization_meeting_participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id UUID NOT NULL REFERENCES public.organization_meetings(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    left_at TIMESTAMP WITH TIME ZONE NULL,
    is_muted BOOLEAN NOT NULL DEFAULT false,
    is_camera_off BOOLEAN NOT NULL DEFAULT false,
    is_screen_sharing BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT uq_organization_meeting_participants UNIQUE (meeting_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_organization_meeting_participants_meeting_left
    ON public.organization_meeting_participants(meeting_id, left_at);
CREATE INDEX IF NOT EXISTS idx_organization_meeting_participants_org_member
    ON public.organization_meeting_participants(organization_id, member_id);

ALTER TABLE public.organization_meeting_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_meeting_participants REPLICA IDENTITY FULL;

-- RLS Policies for organization_meetings
DROP POLICY IF EXISTS "Org members can view same-org meetings" ON public.organization_meetings;
DROP POLICY IF EXISTS "Org members can create same-org meetings" ON public.organization_meetings;
DROP POLICY IF EXISTS "Org members can update same-org meetings" ON public.organization_meetings;
DROP POLICY IF EXISTS "Creators and org admins can delete meetings" ON public.organization_meetings;

CREATE POLICY "Org members can view same-org meetings"
ON public.organization_meetings
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can create same-org meetings"
ON public.organization_meetings
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (created_by IS NULL OR created_by = public.current_user_member_id())
);

CREATE POLICY "Org members can update same-org meetings"
ON public.organization_meetings
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Creators and org admins can delete meetings"
ON public.organization_meetings
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        created_by = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

-- RLS Policies for organization_meeting_participants
DROP POLICY IF EXISTS "Org members can view same-org meeting participants" ON public.organization_meeting_participants;
DROP POLICY IF EXISTS "Org members can join same-org meetings" ON public.organization_meeting_participants;
DROP POLICY IF EXISTS "Members can update own meeting participant state" ON public.organization_meeting_participants;
DROP POLICY IF EXISTS "Members and admins can remove meeting participants" ON public.organization_meeting_participants;

CREATE POLICY "Org members can view same-org meeting participants"
ON public.organization_meeting_participants
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can join same-org meetings"
ON public.organization_meeting_participants
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND member_id = public.current_user_member_id()
    AND EXISTS (
        SELECT 1 FROM public.organization_meetings m
        WHERE m.id = organization_meeting_participants.meeting_id
          AND m.organization_id = organization_meeting_participants.organization_id
    )
);

CREATE POLICY "Members can update own meeting participant state"
ON public.organization_meeting_participants
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Members and admins can remove meeting participants"
ON public.organization_meeting_participants
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_meetings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_meeting_participants TO authenticated;

-- Register Meeting tables in supabase_realtime publication
DO $$
DECLARE
    tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY ARRAY[
            'organization_meetings',
            'organization_meeting_participants'
        ]
        LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END
$$;

-- =========================================================
-- 10C. Ticket 1.7: Teams, Channel Member Management & @Mentions
-- =========================================================

-- Organization Teams
CREATE TABLE IF NOT EXISTS public.organization_teams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    created_by UUID REFERENCES public.organization_members(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);
ALTER TABLE public.organization_teams
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.organization_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now());

CREATE INDEX IF NOT EXISTS idx_organization_teams_org_id
    ON public.organization_teams(organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_organization_teams_org_lower_name
    ON public.organization_teams(organization_id, lower(name));

ALTER TABLE public.organization_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_teams REPLICA IDENTITY FULL;

-- 10.2 Organization Team Members
CREATE TABLE IF NOT EXISTS public.organization_team_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id UUID NOT NULL REFERENCES public.organization_teams(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('admin', 'member')),
    joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_organization_team_members UNIQUE (team_id, member_id)
);

ALTER TABLE public.organization_team_members
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member',
    ADD COLUMN IF NOT EXISTS joined_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now());

CREATE INDEX IF NOT EXISTS idx_organization_team_members_team
    ON public.organization_team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_organization_team_members_member
    ON public.organization_team_members(member_id);
CREATE INDEX IF NOT EXISTS idx_organization_team_members_org
    ON public.organization_team_members(organization_id);

ALTER TABLE public.organization_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_team_members REPLICA IDENTITY FULL;

-- 10.3 Add team_id on chat_channels and mentions (UUID[]) on chat_messages
ALTER TABLE public.chat_channels
    ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.organization_teams(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_chat_channels_team_id
    ON public.chat_channels(team_id);

ALTER TABLE public.chat_messages
    ADD COLUMN IF NOT EXISTS mentions UUID[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_chat_messages_mentions
    ON public.chat_messages USING GIN (mentions);

ALTER TABLE public.chat_channels REPLICA IDENTITY FULL;
ALTER TABLE public.chat_channel_members REPLICA IDENTITY FULL;
ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;

-- 10.4 RLS Policies for organization_teams
DROP POLICY IF EXISTS "Org members can view same-org teams" ON public.organization_teams;
DROP POLICY IF EXISTS "Org members can create same-org teams" ON public.organization_teams;
DROP POLICY IF EXISTS "Team admins and org admins can update teams" ON public.organization_teams;
DROP POLICY IF EXISTS "Team admins and org admins can delete teams" ON public.organization_teams;

CREATE POLICY "Org members can view same-org teams"
ON public.organization_teams
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can create same-org meetings"
ON public.organization_meetings
CREATE POLICY "Org members can create same-org teams"
ON public.organization_teams
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (created_by IS NULL OR created_by = public.current_user_member_id())
);

CREATE POLICY "Org members can update same-org meetings"
ON public.organization_meetings
);

CREATE POLICY "Team admins and org admins can update teams"
ON public.organization_teams
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Creators and org admins can delete meetings"
ON public.organization_meetings
    AND (
        public.is_org_admin_for(organization_id)
        OR created_by = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_team_members tm
            WHERE tm.team_id = organization_teams.id
              AND tm.member_id = public.current_user_member_id()
              AND tm.role = 'admin'
        )
    )
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
);

CREATE POLICY "Team admins and org admins can delete teams"
ON public.organization_teams
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        created_by = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

-- RLS Policies for organization_meeting_participants
DROP POLICY IF EXISTS "Org members can view same-org meeting participants" ON public.organization_meeting_participants;
DROP POLICY IF EXISTS "Org members can join same-org meetings" ON public.organization_meeting_participants;
DROP POLICY IF EXISTS "Members can update own meeting participant state" ON public.organization_meeting_participants;
DROP POLICY IF EXISTS "Members and admins can remove meeting participants" ON public.organization_meeting_participants;

CREATE POLICY "Org members can view same-org meeting participants"
ON public.organization_meeting_participants
        public.is_org_admin_for(organization_id)
        OR created_by = public.current_user_member_id()
        OR EXISTS (
            SELECT 1 FROM public.organization_team_members tm
            WHERE tm.team_id = organization_teams.id
              AND tm.member_id = public.current_user_member_id()
              AND tm.role = 'admin'
        )
    )
);

-- 10.5 RLS Policies for organization_team_members
DROP POLICY IF EXISTS "Org members can view same-org team members" ON public.organization_team_members;
DROP POLICY IF EXISTS "Team admins and org admins can insert team members" ON public.organization_team_members;
DROP POLICY IF EXISTS "Team admins and org admins can update team members" ON public.organization_team_members;
DROP POLICY IF EXISTS "Team admins and org admins can delete team members" ON public.organization_team_members;

CREATE POLICY "Org members can view same-org team members"
ON public.organization_team_members
FOR SELECT
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    OR (auth.jwt() -> 'user_metadata' ->> 'role') = 'super_admin'
);

CREATE POLICY "Org members can join same-org meetings"
ON public.organization_meeting_participants
CREATE POLICY "Team admins and org admins can insert team members"
ON public.organization_team_members
FOR INSERT
TO authenticated
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND member_id = public.current_user_member_id()
    AND EXISTS (
        SELECT 1 FROM public.organization_meetings m
        WHERE m.id = organization_meeting_participants.meeting_id
          AND m.organization_id = organization_meeting_participants.organization_id
    )
);

CREATE POLICY "Members can update own meeting participant state"
ON public.organization_meeting_participants
    AND (
        public.is_org_admin_for(organization_id)
        OR EXISTS (
            SELECT 1 FROM public.organization_teams t
            WHERE t.id = organization_team_members.team_id
              AND t.organization_id = organization_team_members.organization_id
              AND t.created_by = public.current_user_member_id()
        )
        OR EXISTS (
            SELECT 1 FROM public.organization_team_members tm
            WHERE tm.team_id = organization_team_members.team_id
              AND tm.member_id = public.current_user_member_id()
              AND tm.role = 'admin'
        )
    )
);

CREATE POLICY "Team admins and org admins can update team members"
ON public.organization_team_members
FOR UPDATE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
        public.is_org_admin_for(organization_id)
        OR EXISTS (
            SELECT 1 FROM public.organization_team_members tm
            WHERE tm.team_id = organization_team_members.team_id
              AND tm.member_id = public.current_user_member_id()
              AND tm.role = 'admin'
        )
    )
)
WITH CHECK (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

CREATE POLICY "Members and admins can remove meeting participants"
ON public.organization_meeting_participants
);

CREATE POLICY "Team admins and org admins can delete team members"
ON public.organization_team_members
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
        OR EXISTS (
            SELECT 1 FROM public.organization_team_members tm
            WHERE tm.team_id = organization_team_members.team_id
              AND tm.member_id = public.current_user_member_id()
              AND tm.role = 'admin'
        )
    )
);

-- 10.6 Channel deletion & member management RLS policies
DROP POLICY IF EXISTS "Channel admins and org admins can delete group channels" ON public.chat_channels;
CREATE POLICY "Channel admins and org admins can delete group channels"
ON public.chat_channels
FOR DELETE
TO authenticated
USING (
    organization_id = public.current_user_organization_id()
    AND (
        member_id = public.current_user_member_id()
        OR public.is_org_admin_for(organization_id)
    )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_meetings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_meeting_participants TO authenticated;

-- Register Meeting tables in supabase_realtime publication
    AND type = 'group'
    AND lower(coalesce(name, '')) <> 'general'
    AND (
        public.is_org_admin_for(organization_id)
        OR EXISTS (
            SELECT 1 FROM public.chat_channel_members ccm
            WHERE ccm.channel_id = chat_channels.id
              AND ccm.member_id = public.current_user_member_id()
              AND ccm.role = 'admin'
        )
    )
);

DROP POLICY IF EXISTS "Channel admins and org admins can update channel members" ON public.chat_channel_members;
CREATE POLICY "Channel admins and org admins can update channel members"
ON public.chat_channel_members
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.chat_channels ch
        WHERE ch.id = chat_channel_members.channel_id
          AND ch.organization_id = public.current_user_organization_id()
          AND (
              public.is_org_admin_for(ch.organization_id)
              OR EXISTS (
                  SELECT 1 FROM public.chat_channel_members adm
                  WHERE adm.channel_id = ch.id
                    AND adm.member_id = public.current_user_member_id()
                    AND adm.role = 'admin'
              )
          )
    )
);

DROP POLICY IF EXISTS "Channel admins, org admins, or self can remove channel members" ON public.chat_channel_members;
CREATE POLICY "Channel admins, org admins, or self can remove channel members"
ON public.chat_channel_members
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.chat_channels ch
        WHERE ch.id = chat_channel_members.channel_id
          AND ch.organization_id = public.current_user_organization_id()
          AND (
              chat_channel_members.member_id = public.current_user_member_id()
              OR public.is_org_admin_for(ch.organization_id)
              OR EXISTS (
                  SELECT 1 FROM public.chat_channel_members adm
                  WHERE adm.channel_id = ch.id
                    AND adm.member_id = public.current_user_member_id()
                    AND adm.role = 'admin'
              )
          )
    )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_teams TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_team_members TO authenticated;
GRANT DELETE ON public.chat_channels TO authenticated;
GRANT UPDATE, DELETE ON public.chat_channel_members TO authenticated;

-- Register Teams and Channel Members in supabase_realtime publication
DO $$
DECLARE
    tbl TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY ARRAY[
            'organization_meetings',
            'organization_meeting_participants'
            'organization_teams',
            'organization_team_members',
            'chat_channel_members'
        ]
        LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END
$$;

-- =========================================================
-- 11. Ticket 1.12: Global Workspace Search & Discovery Indexes
-- =========================================================

CREATE INDEX IF NOT EXISTS idx_chat_messages_org_content_fts
    ON public.chat_messages USING GIN (to_tsvector('simple', coalesce(content, '')));
CREATE INDEX IF NOT EXISTS idx_chat_channels_org_lower_name
    ON public.chat_channels(organization_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_organization_teams_org_lower_name
    ON public.organization_teams(organization_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_organization_members_org_lower_name
    ON public.organization_members(organization_id, lower(display_name));
CREATE INDEX IF NOT EXISTS idx_organization_members_org_lower_email
    ON public.organization_members(organization_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_organization_tasks_org_lower_title
    ON public.organization_tasks(organization_id, lower(title));
CREATE INDEX IF NOT EXISTS idx_organization_tasks_org_lower_ticket
    ON public.organization_tasks(organization_id, lower(ticket_code));
CREATE INDEX IF NOT EXISTS idx_organization_events_org_lower_title
    ON public.organization_events(organization_id, lower(title));
