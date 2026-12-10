import { redirect } from "next/navigation";

export default function PrototypeTasksRedirectPage() {
    redirect("/organization/tasks");
}