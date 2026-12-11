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

// PATCH /api/organization/tasks/[taskId] - Update task fields, status, or drag-and-drop position
export async function PATCH(
  request: Request,
  context: { params: Promise<{ taskId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { taskId } = await context.params;
    const trimmedId = taskId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid task ID." }, { status: 400 });
    }

    const { data: existing, error: fetchError } = await ctx.db
      .from("organization_tasks")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchError) {
      if (isMissingTableError(fetchError)) {
        return missingTableResponse("organization_tasks");
      }
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (body.title !== undefined) {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) {
        return NextResponse.json(
          { error: "Task title cannot be empty." },
          { status: 400 }
        );
      }
      updates.title = title;
    }

    if (body.description !== undefined) {
      updates.description =
        typeof body.description === "string" ? body.description.trim() || null : null;
    }

    if (body.ticket_code !== undefined) {
      updates.ticket_code =
        typeof body.ticket_code === "string" ? body.ticket_code.trim() || null : null;
    }

    if (body.status !== undefined) {
      if (!VALID_STATUSES.includes(body.status)) {
        return NextResponse.json(
          { error: "Invalid task status." },
          { status: 400 }
        );
      }
      updates.status = body.status;
    }

    if (body.priority !== undefined) {
      if (!VALID_PRIORITIES.includes(body.priority)) {
        return NextResponse.json(
          { error: "Priority must be Low, Medium, or High." },
          { status: 400 }
        );
      }
      updates.priority = body.priority;
    }

    if (body.due_date !== undefined) {
      updates.due_date =
        typeof body.due_date === "string" ? body.due_date.trim() || null : null;
    }

    if (typeof body.position === "number" && Number.isFinite(body.position)) {
      updates.position = Math.max(0, Math.floor(body.position));
    }

    if (body.subtasks !== undefined) {
      updates.subtasks = sanitizeSubtasks(body.subtasks);
    }

    if (body.assignee_id !== undefined) {
      if (body.assignee_id === null || body.assignee_id === "") {
        updates.assignee_id = null;
        updates.assignee_name =
          typeof body.assignee_name === "string" ? body.assignee_name.trim() || null : null;
      } else if (
        typeof body.assignee_id === "string" &&
        UUID_REGEX.test(body.assignee_id.trim())
      ) {
        const candidateId = body.assignee_id.trim();
        const { data: memberRow } = await ctx.db
          .from("organization_members")
          .select("id, display_name, email")
          .eq("id", candidateId)
          .eq("organization_id", ctx.organizationId)
          .maybeSingle();

        if (!memberRow) {
          return NextResponse.json(
            { error: "Assignee not found in this organization." },
            { status: 400 }
          );
        }

        updates.assignee_id = memberRow.id;
        updates.assignee_name =
          memberRow.display_name || memberRow.email?.split("@")[0] || null;
      }
    } else if (body.assignee_name !== undefined) {
      updates.assignee_name =
        typeof body.assignee_name === "string" ? body.assignee_name.trim() || null : null;
    }

    const { data: updatedTask, error: updateError } = await ctx.db
      .from("organization_tasks")
      .update(updates)
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    if (updateError) {
      if (isMissingTableError(updateError)) {
        return missingTableResponse("organization_tasks");
      }
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    if (
      updatedTask?.assignee_id &&
      updatedTask.assignee_id !== existing.assignee_id &&
      updatedTask.assignee_id !== ctx.currentMember.id
    ) {
      const actorName =
        ctx.currentMember.display_name?.trim() ||
        ctx.currentMember.email.split("@")[0] ||
        "A teammate";
      const codePrefix = updatedTask.ticket_code ? `${updatedTask.ticket_code} ` : "";
      await createOrganizationNotifications({
        db: ctx.db,
        organizationId: ctx.organizationId,
        actorId: ctx.currentMember.id,
        recipientIds: [updatedTask.assignee_id],
        type: "task_assigned",
        title: `New task assigned: ${updatedTask.title}`,
        body: `${actorName} assigned ${codePrefix}(${updatedTask.priority} priority) to you.`,
        linkUrl: `/organization/tasks?taskId=${updatedTask.id}`,
        referenceId: updatedTask.id,
      });
    }

    return NextResponse.json({ success: true, task: updatedTask }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update task";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/organization/tasks/[taskId] - Delete task in caller's organization
export async function DELETE(
  request: Request,
  context: { params: Promise<{ taskId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { taskId } = await context.params;
    const trimmedId = taskId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid task ID." }, { status: 400 });
    }

    const { error: deleteError } = await ctx.db
      .from("organization_tasks")
      .delete()
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId);

    if (deleteError) {
      if (isMissingTableError(deleteError)) {
        return missingTableResponse("organization_tasks");
      }
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    return NextResponse.json(
      { success: true, deletedId: trimmedId },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete task";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
