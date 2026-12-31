"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Role } from "@/lib/types";

/**
 * Research Office: creates Department Staff accounts only.
 * Department Staff: creates the advisers and student groups of their own college
 * (an adviser becomes a program coordinator through set_program_coordinator).
 */
async function requireStaff() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");
  const { data } = await supabase.from("profiles").select("role,is_active,department_id").eq("id", user.id).single();
  if (!data?.is_active || (data.role !== "research_office" && data.role !== "staff"))
    throw new Error("Only the RDEC or Department Staff can do this");
  return { supabase, role: data.role as Role, department_id: data.department_id as string | null };
}

export async function createAccount(input: {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  role: Role;
  department_id: string | null;
  id_number: string;
  program: string;
  group_members?: string[];
}): Promise<{ error?: string }> {
  try {
    const staff = await requireStaff();
    if (!process.env.SUPABASE_SECRET_KEY) return { error: "SUPABASE_SECRET_KEY is not set on the server." };
    if (input.password.length < 8) return { error: "Password must be at least 8 characters." };
    if (!input.first_name.trim() || !input.last_name.trim()) return { error: "Enter the first name and last name." };

    const role = input.role;
    let department_id = input.department_id;
    if (staff.role === "staff") {
      if (role !== "adviser" && role !== "student")
        return { error: "Department staff create adviser and student group accounts. Make an adviser a coordinator in Program coordinators." };
      department_id = staff.department_id; // always their own college
    } else if (role !== "staff") {
      return { error: "The RDEC creates Department Staff accounts only. Everyone else is added by their department staff." };
    }
    if (!department_id) return { error: "Choose the college." };

    const admin = createAdminClient();
    const email = input.email.trim().toLowerCase();
    // the sign-up trigger reads the role, college and program from here (users cannot write to it)
    const { error: pendError } = await admin.from("pending_accounts").upsert({ email, role, department_id, program: input.program.trim() || null });
    if (pendError) return { error: pendError.message };
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      app_metadata: { role }, // read by handle_new_user; users cannot set app_metadata themselves
      user_metadata: {
        first_name: input.first_name.trim(),
        last_name: input.last_name.trim(),
        department_id,
        id_number: input.id_number.trim(),
        program: input.program.trim(),
        group_members: role === "student" ? (input.group_members ?? []).map((m) => m.trim()).filter(Boolean).slice(0, 10) : [],
      },
    });
    if (error) {
      await admin.from("pending_accounts").delete().eq("email", email);
      return { error: error.message };
    }
    if (!created.user) return { error: "The account was not created." };
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed" };
  }
}

export async function resetPassword(userId: string, password: string): Promise<{ error?: string }> {
  try {
    const staff = await requireStaff();
    if (password.length < 8) return { error: "Password must be at least 8 characters." };
    const { data: target } = await staff.supabase.from("profiles").select("department_id,role").eq("id", userId).single();
    if (staff.role === "staff") {
      if (target?.department_id !== staff.department_id || !["adviser", "coordinator", "student"].includes(target?.role ?? ""))
        return { error: "You can only reset passwords of advisers, coordinators and student groups in your college." };
    } else if (target?.role !== "staff") {
      return { error: "The RDEC resets Department Staff passwords only." };
    }
    const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password });
    return error ? { error: error.message } : {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed" };
  }
}
