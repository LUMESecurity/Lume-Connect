import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { isOrgAdmin } from "@/lib/supabase/chat-server";
import { ChatChannel } from "@/lib/supabase/types";

async function authorizeChannelAdmin(
  ctx: NonNullable<Awaited<ReturnType<typeof requireOrgApiContext>>["ctx"]>,
  channelId: string
): Promise<{ channel: ChatChannel | null; errorResponse: NextResponse | null }> {
  const { data: channel, error: chErr } = await ctx.db
    .from("chat_channels")
    .select("*")
    .eq("id", channelId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  if (chErr) {
    if (isMissingTableError(chErr)) {
      return { channel: null, errorResponse: missingTableResponse("chat_channels") };
    }
    return {
      channel: null,
      errorResponse: NextResponse.json({ error: chErr.message }, { status: 500 }),
    };
  }

  if (!channel) {
    return {
      channel: null,
      errorResponse: NextResponse.json({ error: "Channel not found." }, { status: 404 }),
    };
  }

  if (channel.type !== "group") {
    return {
      channel: null,
      errorResponse: NextResponse.json(
        { error: "Direct message conversations cannot be edited or deleted." },
        { status: 400 }
      ),
    };
  }

  const { data: membership } = await ctx.db
    .from("chat_channel_members")
    .select("role")
    .eq("channel_id", channelId)
    .eq("member_id", ctx.currentMember.id)
    .maybeSingle();

  const canManage = isOrgAdmin(ctx) || membership?.role === "admin";
  if (!canManage) {
    return {
      channel: null,
      errorResponse: NextResponse.json(
        {
          error:
            "Forbidden: Only channel admins or organization admins can manage channel settings.",
        },
        { status: 403 }
      ),
    };
  }

  return { channel: channel as ChatChannel, errorResponse: null };
}

// PATCH /api/organization/chat/channels/[channelId] - Rename, edit description, or assign team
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

    const { channel, errorResponse: authErr } = await authorizeChannelAdmin(
      ctx,
      trimmedId
    );
    if (authErr || !channel) return authErr!;

    const body = await request.json().catch(() => ({}));
    const isGeneral = (channel.name || "").trim().toLowerCase() === "general";

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.name === "string") {
      const normalized = body.name.trim().replace(/^#/, "").trim();
      if (!normalized) {
        return NextResponse.json(
          { error: "Channel name cannot be empty." },
          { status: 400 }
        );
      }
      if (normalized.length > 60) {
        return NextResponse.json(
          { error: "Channel name must be 60 characters or fewer." },
          { status: 400 }
        );
      }
      if (isGeneral && normalized.toLowerCase() !== "general") {
        return NextResponse.json(
          { error: "The #general channel cannot be renamed." },
          { status: 400 }
        );
      }
      updates.name = normalized;
    }

    if (body.description !== undefined) {
      updates.description =
        typeof body.description === "string"
          ? body.description.trim() || null
          : null;
    }

    if (body.teamId !== undefined || body.team_id !== undefined) {
      const rawTeamId = body.teamId ?? body.team_id;
      if (rawTeamId === null || rawTeamId === "") {
        updates.team_id = null;
      } else if (typeof rawTeamId === "string" && UUID_REGEX.test(rawTeamId.trim())) {
        const cleanTeamId = rawTeamId.trim();
        const { data: teamRow, error: teamErr } = await ctx.db
          .from("organization_teams")
          .select("id")
          .eq("id", cleanTeamId)
          .eq("organization_id", ctx.organizationId)
          .maybeSingle();

        if (teamErr && isMissingTableError(teamErr)) {
          return missingTableResponse("organization_teams");
        }
        if (!teamRow) {
          return NextResponse.json(
            { error: "Selected team not found in this organization." },
            { status: 404 }
          );
        }
        updates.team_id = cleanTeamId;
      } else {
        return NextResponse.json({ error: "Invalid team ID." }, { status: 400 });
      }
    }

    const { data: updated, error: updateErr } = await ctx.db
      .from("chat_channels")
      .update(updates)
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    if (updateErr) {
      if (isMissingTableError(updateErr)) {
        return missingTableResponse("chat_channels");
      }
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, channel: updated }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update channel";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/organization/chat/channels/[channelId] - Delete a non-#general group channel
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

    const { channel, errorResponse: authErr } = await authorizeChannelAdmin(
      ctx,
      trimmedId
    );
    if (authErr || !channel) return authErr!;

    if ((channel.name || "").trim().toLowerCase() === "general") {
      return NextResponse.json(
        { error: "The #general channel cannot be deleted." },
        { status: 400 }
      );
    }

    const { error: delErr } = await ctx.db
      .from("chat_channels")
      .delete()
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    return NextResponse.json(
      { success: true, deletedId: trimmedId },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete channel";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
