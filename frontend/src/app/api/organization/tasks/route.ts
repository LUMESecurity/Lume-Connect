import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { createOrganizationNotifications } from "@/lib/supabase/notifications-server";
import { OrgTaskPriority, OrgTaskStatus, OrgTaskSubtask } from "@/lib/supabase/types";

const VALID_STATUSES: OrgTaskStatus[] = [
  "not_started",
  "todo",
  "in_progress",
  "in_review",
  "completed",
];
const VALID_PRIORITIES: OrgTaskPriority[] = ["Low", "Medium", "High"];

function sanitizeSubtasks(raw: unknown): OrgTaskSubtask[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `sub-${Date.now()}-${idx}`,
      title: typeof item.title === "string" ? item.title.trim() : "",
      completed: Boolean(item.completed),
    }))
    .filter((st) => st.title.length > 0);
}

// GET /api/organization/tasks - List all tasks & active org members for the caller's organization
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const [{ data: tasksData, error: tasksError }, { data: membersData, error: membersError }] =
      await Promise.all([
        ctx.db
          .from("organization_tasks")
          .select("*")
          .eq("organization_id", ctx.organizationId)
          .order("position", { ascending: true })
          .order("created_at", { ascending: true }),
        ctx.db
          .from("organization_members")
          .select("*")
          .eq("organization_id", ctx.organizationId)
          .neq("status", "deactivated")
          .order("display_name", { ascending: true }),
      ]);

    if (tasksError) {
      if (isMissingTableError(tasksError)) {
        return missingTableResponse("organization_tasks");
      }
      return NextResponse.json({ error: tasksError.message }, { status: 500 });
    }

    if (membersError && !isMissingTableError(membersError)) {
      console.warn("[API GET /api/organization/tasks] Members warning:", membersError.message);
    }

    return NextResponse.json(
      {
        success: true,
        tasks: tasksData || [],
        members: membersData || [ctx.currentMember],
        currentMemberId: ctx.currentMember.id,
        organizationId: ctx.organizationId,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load organization tasks";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/tasks - Create a new task in the caller's organization
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const status: OrgTaskStatus = VALID_STATUSES.includes(body.status)
      ? body.status
      : "todo";
    const priority: OrgTaskPriority = VALID_PRIORITIES.includes(body.priority)
      ? body.priority
      : "Medium";
    const dueDate = typeof body.due_date === "string" ? body.due_date.trim() : null;
    const rawTicketCode =
      typeof body.ticket_code === "string" ? body.ticket_code.trim() : "";
    const subtasks = sanitizeSubtasks(body.subtasks);

    if (!title) {
      return NextResponse.json(
        { error: "Task title is required." },
        { status: 400 }
      );
    }

    // Resolve assignee within the same organization
    let assigneeId: string | null = null;
    let assigneeName: string | null =
      typeof body.assignee_name === "string" ? body.assignee_name.trim() || null : null;

    if (typeof body.assignee_id === "string" && UUID_REGEX.test(body.assignee_id.trim())) {
      const candidateId = body.assignee_id.trim();
      const { data: memberRow } = await ctx.db
        .from("organization_members")
        .select("id, display_name, email")
        .eq("id", candidateId)
        .eq("organization_id", ctx.organizationId)
        .maybeSingle();

      if (memberRow) {
        assigneeId = memberRow.id;
        assigneeName =
          memberRow.display_name || memberRow.email?.split("@")[0] || assigneeName;
      }
    }

    // Compute next position in column and auto-generate ticket_code if omitted
    const [{ data: maxPosRow, error: posError }, { count: orgTaskCount }] =
      await Promise.all([
        ctx.db
          .from("organization_tasks")
          .select("position")
          .eq("organization_id", ctx.organizationId)
          .eq("status", status)
          .order("position", { ascending: false })
          .limit(1)
          .maybeSingle(),
        ctx.db
          .from("organization_tasks")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", ctx.organizationId),
      ]);

    if (posError && isMissingTableError(posError)) {
      return missingTableResponse("organization_tasks");
    }

    const nextPosition =
      typeof maxPosRow?.position === "number" ? maxPosRow.position + 1 : 0;
    const ticketCode =
      rawTicketCode || `LUME-${101 + (typeof orgTaskCount === "number" ? orgTaskCount : 0)}`;

    const now = new Date().toISOString();
    const { data: createdTask, error: insertError } = await ctx.db
      .from("organization_tasks")
      .insert({
        organization_id: ctx.organizationId,
        ticket_code: ticketCode,
        title,
        description: description || null,
        status,
        priority,
        assignee_id: assigneeId,
        assignee_name: assigneeName,
        due_date: dueDate || null,
        position: nextPosition,
        subtasks,
        created_by: UUID_REGEX.test(ctx.session.user?.id || "")
          ? ctx.session.user!.id
          : null,
        created_at: now,
        updated_at: now,
      })
      .select("*")
      .single();

    if (insertError) {
      if (isMissingTableError(insertError)) {
        return missingTableResponse("organization_tasks");
      }
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    if (assigneeId && assigneeId !== ctx.currentMember.id && createdTask) {
      const actorName =
        ctx.currentMember.display_name?.trim() ||
        ctx.currentMember.email.split("@")[0] ||
        "A teammate";
      const snippet = description ? description.slice(0, 140) : "";
      await createOrganizationNotifications({
        db: ctx.db,
        organizationId: ctx.organizationId,
        actorId: ctx.currentMember.id,
        recipientIds: [assigneeId],
        type: "task_assigned",
        title: `New task assigned: ${createdTask.title}`,
        body: snippet
          ? `${actorName} assigned ${ticketCode}: ${snippet}`
          : `${actorName} assigned ${ticketCode} (${priority} priority) to you.`,
        linkUrl: `/organization/tasks?taskId=${createdTask.id}`,
        referenceId: createdTask.id,
      });
    }

    return NextResponse.json(
      { success: true, task: createdTask },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to create task";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
