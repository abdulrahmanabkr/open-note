import type { RowDataPacket } from 'mysql2';
import { pool } from '../db/pool';
import type { Role } from './jwt';

export interface PublicUser {
  id: number;
  fullName: string;
  email: string;
  role: Role;
  schoolId: number | null;
  schoolName: string | null;
  departmentId: number | null;
  departmentName: string | null;
  level: string | null;
  /** Private: returned only to the owner and to admins. Never add to public payloads (notes/announcements use explicit publisher/author fields). */
  matricNo: string | null;
  bio: string | null;
  avatarPath: string | null;
  emailVerified: boolean;
  createdAt: Date;
}

export interface UserRow extends RowDataPacket {
  id: number;
  full_name: string;
  email: string;
  role: Role;
  school_id: number | null;
  school_name: string | null;
  department_id: number | null;
  department_name: string | null;
  level: string | null;
  matric_no: string | null;
  bio: string | null;
  avatar_path: string | null;
  email_verified: number;
  created_at: Date;
}

export const USER_SELECT = `
  SELECT u.id, u.full_name, u.email, u.role,
         u.school_id, s.name AS school_name,
         u.department_id, d.name AS department_name,
         u.level, u.matric_no, u.bio, u.avatar_path, u.email_verified, u.created_at
  FROM users u
  LEFT JOIN schools s ON s.id = u.school_id
  LEFT JOIN departments d ON d.id = u.department_id
`;

export function mapUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    schoolId: row.school_id,
    schoolName: row.school_name,
    departmentId: row.department_id,
    departmentName: row.department_name,
    level: row.level,
    matricNo: row.matric_no,
    bio: row.bio,
    avatarPath: row.avatar_path,
    emailVerified: Boolean(row.email_verified),
    createdAt: row.created_at,
  };
}

export async function findUserById(id: number): Promise<PublicUser | null> {
  const [rows] = await pool.execute<UserRow[]>(`${USER_SELECT} WHERE u.id = ? LIMIT 1`, [id]);
  return rows[0] ? mapUser(rows[0]) : null;
}

export async function findUserWithPassword(email: string) {
  const [rows] = await pool.execute<
    Array<UserRow & { password_hash: string; role: Role; email_verification_sent_at: number | null }>
  >(
    `SELECT u.id, u.full_name, u.email, u.password_hash, u.role,
            u.school_id, s.name AS school_name,
            u.department_id, d.name AS department_name,
            u.level, u.matric_no, u.bio, u.avatar_path, u.email_verified,
            u.email_verification_sent_at, u.created_at
     FROM users u
     LEFT JOIN schools s ON s.id = u.school_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.email = ? LIMIT 1`,
    [email.toLowerCase()],
  );
  return rows[0] ?? null;
}
