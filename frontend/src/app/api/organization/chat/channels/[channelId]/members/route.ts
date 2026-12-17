import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  filterActiveOrgMemberIds,
  isOrgAdmin,
  verifyChannelMembership,
} from "@/lib/supabase/chat-server";
import {
  ChatChannel,
  ChatChannelMember,
  OrganizationMember,
} from "@/lib/supabase/types";

type ChannelMemberProfile = Pick<
  OrganizationMember,
  | "id"
  | "email"
  | "display_name"
  | "avatar_url"
  | "job_title"
  | "presence_status"
  | "status"
>;

async function loadGroupChannelWithCallerRole(
  ctx: NonNullable<Awaited<ReturnType<typeof requireOrgApiContext>>["ctx"]>,
  channelId: string
): Promise<{
  channel: ChatChannel | null;
  callerRole: string | null;
  canManage: boolean;
  errorResponse: NextResponse | null;
}> {
  const { data: channel, error: chErr } = await ctx.db
    .from("chat_channels")
    .select("*")
    .eq("id", channelId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  if (chErr) {
    if (isMissingTableError(chErr)) {
      return {
        channel: null,
        callerRole: null,
        canManage: false,
        errorResponse: missingTableResponse("chat_channels"),
      };
    }
    return {
      channel: null,
      callerRole: null,
      canManage: false,
      errorResponse: NextResponse.json({ error: chErr.message }, { status: 500 }),
    };
  }

  if (!channel) {
    return {
      channel: null,
      callerRole: null,
      canManage: false,
      errorResponse: NextResponse.json(
        { error: "Channel not found." },
        { status: 404 }
      ),
    };
  }

  if (channel.type !== "group") {
    return {
      channel: null,
      callerRole: null,
      canManage: false,
      errorResponse: NextResponse.json(
        { error: "Member management is only available for group channels." },
        { status: 400 }
      ),
    };
  }

  const { data: myMembership } = await ctx.db
    .from("chat_channel_members")
    .select("role")
    .eq("channel_id", channelId)
    .eq("member_id", ctx.currentMember.id)
    .maybeSingle();

  const orgAdmin = isOrgAdmin(ctx);
  if (!myMembership && !orgAdmin) {
    return {
      channel: null,
      callerRole: null,
      canManage: false,
      errorResponse: NextResponse.json(
        { error: "Forbidden: You are not a member of this channel." },
        { status: 403 }
      ),
    };
  }

  const callerRole = myMembership?.role || null;
  const canManage = orgAdmin || callerRole === "admin";

  return {
    channel: channel as ChatChannel,
    callerRole,
    canManage,
    errorResponse: null,
  };
}

// GET /api/organization/chat/channels/[channelId]/members
export async function GET(
  request: Request,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { channelId } = await context.params;
    const trimmedId = channelId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const { channel, callerRole, canManage, errorResponse: accessErr } =
      await loadGroupChannelWithCallerRole(ctx, trimmedId);
    if (accessErr || !channel) return accessErr!;

    const [{ data: memberRows, error: memErr }, { data: profiles }] =
      await Promise.all([
        ctx.db
          .from("chat_channel_members")
          .select("*")
          .eq("channel_id", trimmedId)
          .order("joined_at", { ascending: true }),
        ctx.db
          .from("organization_members")
          .select(
            "id, email, display_name, avatar_url, job_title, presence_status, status"
          )
          .eq("organization_id", ctx.organizationId)
          .eq("status", "active"),
      ]);

    if (memErr) {
      if (isMissingTableError(memErr)) {
        return missingTableResponse("chat_channel_members");
      }
      return NextResponse.json({ error: memErr.message }, { status: 500 });
    }

    const profileMap = new Map<string, ChannelMemberProfile>(
      ((profiles as ChannelMemberProfile[]) || []).map((p) => [p.id, p])
    );

    const members: ChatChannelMember[] = ((memberRows as ChatChannelMember[]) || [])
      .filter((row) => profileMap.has(row.member_id))
      .map((row) => ({
        ...row,
        member: profileMap.get(row.member_id) || null,
      }));

    return NextResponse.json(
      {
        success: true,
        channel,
        members,
        callerRole,
        canManage,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to load channel members";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/chat/channels/[channelId]/members - Add active org members
export async function POST(
  request: Request,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { channelId } = await context.params;
    const trimmedId = channelId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const { canManage, errorResponse: accessErr } =
      await loadGroupChannelWithCallerRole(ctx, trimmedId);
    if (accessErr) return accessErr;

    if (!canManage) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Only channel admins or organization admins can add members.",
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawIds: unknown[] = Array.isArray(body.memberIds)
      ? body.memberIds
      : typeof body.memberId === "string"
        ? [body.memberId]
        : [];

    const validIds = await filterActiveOrgMemberIds(
      ctx.db,
      ctx.organizationId,
      rawIds
    );
    if (validIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one active teammate from your organization." },
        { status: 400 }
      );
    }

    const role = body.role === "admin" ? "admin" : "member";
    const { data: existingRows } = await ctx.db
      .from("chat_channel_members")
      .select("member_id")
      .eq("channel_id", trimmedId)
      .in("member_id", validIds);

    const existingSet = new Set(
      (existingRows || []).map((r: { member_id: string }) => r.member_id)
    );
    const toInsert = validIds.filter((id) => !existingSet.has(id));

    if (toInsert.length > 0) {
      const { error: insErr } = await ctx.db
        .from("chat_channel_members")
        .upsert(
          toInsert.map((memberId) => ({
            channel_id: trimmedId,
            member_id: memberId,
            role,
          })),
          { onConflict: "channel_id,member_id" }
        );

      if (insErr) {
        return NextResponse.json({ error: insErr.message }, { status: 500 });
      }
    }

    return NextResponse.json(
      { success: true, addedMemberIds: toInsert },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to add channel members";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/chat/channels/[channelId]/members - Update member role ("admin" | "member")
export async function PATCH(
  request: Request,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { channelId } = await context.params;
    const trimmedId = channelId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const { canManage, errorResponse: accessErr } =
      await loadGroupChannelWithCallerRole(ctx, trimmedId);
    if (accessErr) return accessErr;

    if (!canManage) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Only channel admins or organization admins can update member roles.",
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const memberId =
      typeof body.memberId === "string" ? body.memberId.trim() : "";
    const nextRole =
      body.role === "admin" || body.role === "member" ? body.role : null;

    if (!memberId || !UUID_REGEX.test(memberId) || !nextRole) {
      return NextResponse.json(
        { error: "Valid memberId and role ('admin' | 'member') are required." },
        { status: 400 }
      );
    }

    const { data: targetRow } = await ctx.db
      .from("chat_channel_members")
      .select("id, role")
      .eq("channel_id", trimmedId)
      .eq("member_id", memberId)
      .maybeSingle();

    if (!targetRow) {
      return NextResponse.json(
        { error: "Member is not in this channel." },
        { status: 404 }
      );
    }

    if (targetRow.role === "admin" && nextRole === "member") {
      const { count: adminCount } = await ctx.db
        .from("chat_channel_members")
        .select("id", { count: "exact", head: true })
        .eq("channel_id", trimmedId)
        .eq("role", "admin");

      if ((adminCount ?? 0) <= 1) {
        return NextResponse.json(
          {
            error:
              "Cannot demote the last channel admin. Promote another member to admin first.",
          },
          { status: 400 }
        );
      }
    }

    const { data: updated, error: updErr } = await ctx.db
      .from("chat_channel_members")
      .update({ role: nextRole })
      .eq("channel_id", trimmedId)
      .eq("member_id", memberId)
      .select("*")
      .single();

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, member: updated }, { status: 200 });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to update member role";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/organization/chat/channels/[channelId]/members - Remove member or leave channel
export async function DELETE(
  request: Request,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { channelId } = await context.params;
    const trimmedId = channelId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const { channel, canManage, errorResponse: accessErr } =
      await loadGroupChannelWithCallerRole(ctx, trimmedId);
    if (accessErr || !channel) return accessErr!;

    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const rawTarget =
      url.searchParams.get("memberId") ||
      (typeof body.memberId === "string" ? body.memberId : "") ||
      (body.leave ? ctx.currentMember.id : "");

    const targetMemberId = rawTarget.trim() || ctx.currentMember.id;
    if (!UUID_REGEX.test(targetMemberId)) {
      return NextResponse.json({ error: "Invalid member ID." }, { status: 400 });
    }

    const isSelfLeave = targetMemberId === ctx.currentMember.id;

    if (!isSelfLeave && !canManage) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Only channel admins or organization admins can remove other members.",
        },
        { status: 403 }
      );
    }

    if (isSelfLeave) {
      const { errorResponse: memAccessErr } = await verifyChannelMembership(
        ctx.db,
        trimmedId,
        ctx.organizationId,
        ctx.currentMember.id
      );
      if (memAccessErr) return memAccessErr;
    }

    const { data: targetMembership } = await ctx.db
      .from("chat_channel_members")
      .select("id, role")
      .eq("channel_id", trimmedId)
      .eq("member_id", targetMemberId)
      .maybeSingle();

    if (!targetMembership) {
      return NextResponse.json(
        { error: "Member is not in this channel." },
        { status: 404 }
      );
    }

    // Prevent removing the last channel admin
    if (targetMembership.role === "admin") {
      const { count: adminCount } = await ctx.db
        .from("chat_channel_members")
        .select("id", { count: "exact", head: true })
        .eq("channel_id", trimmedId)
        .eq("role", "admin");

      if ((adminCount ?? 0) <= 1) {
        return NextResponse.json(
          {
            error:
              "Cannot remove the last channel admin. Assign another admin before leaving or removing.",
          },
          { status: 400 }
        );
      }
    }

    const { error: delErr } = await ctx.db
      .from("chat_channel_members")
      .delete()
      .eq("channel_id", trimmedId)
      .eq("member_id", targetMemberId);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    return NextResponse.json(
      { success: true, removedMemberId: targetMemberId, left: isSelfLeave },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to remove channel member";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
