import { apiFetch as request } from '@/lib/api'

export type UserRole = "staff" | "manager" | "admin";

export interface AdminUser {
  uid: string;
  email: string | null;
  name: string;
  role: UserRole | null;
  email_verified: boolean;
  disabled: boolean;
  created_at: number | null;
  last_login: number | null;
}

export async function getUsers() {
  return request<{ users: AdminUser[] }>("/admin/users");
}

export async function assignRole(
  uid: string,
  role: "staff" | "manager"
) {
  return request<{ message: string; user: AdminUser }>(
    `/admin/users/${uid}/role`,
    {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }
  );
}

export async function updateUserStatus(
  uid: string,
  disabled: boolean
) {
  return request<{ message: string; user: AdminUser }>(
    `/admin/users/${uid}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ disabled }),
    }
  );
}