export type Role = "SUPER_ADMIN" | "LIBRARIAN" | "MEMBER";
export type UserStatus = "PENDING" | "CORRECTION_REQUESTED" | "ACTIVE" | "REJECTED" | "DEACTIVATED";

export interface User {
  id: number;
  email: string;
  full_name: string;
  institutional_id: string;
  department: string;
  phone: string;
  member_type: string;
  member_type_display: string;
  role: Role;
  role_display: string;
  status: UserStatus;
  status_display: string;
  status_note: string;
  library_id: string | null;
  date_joined: string;
  approved_at: string | null;
  last_login: string | null;
  /** API path of the private profile photo, or null. Show it with <Avatar>. */
  photo_url: string | null;
  capabilities: string[];
}

export interface Category { id: number; name: string; description: string; is_active: boolean; book_count: number }

export interface Copy {
  id?: number;
  copy_id: string;
  copy_number?: number;
  book?: number;
  floor: string;
  almirah_no: string;
  row_no: string;
  location: string;
  status: string;
  status_display: string;
  acquisition_date?: string | null;
  acquisition_source?: string;
  notes?: string;
}

export interface Book {
  id: number;
  book_id: string;
  title: string;
  authors: string;
  edition: string;
  publisher: string;
  publication_year: number | null;
  isbn: string;
  categories: Category[];
  total_copies: number;
  available_copies: number;
  is_archived: boolean;
  description?: string;
  keywords?: string;
  copies?: Copy[];
}

export interface Loan {
  id: number;
  copy_id: string;
  book_pk: number;
  book_id: string;
  book_title: string;
  book_authors: string;
  location: string;
  member_id: number;
  member_name: string;
  member_library_id: string;
  member_institutional_id: string;
  checkout_date: string;
  due_date: string;
  return_date: string | null;
  status: string;
  status_display: string;
  is_overdue: boolean;
  days_overdue: number;
  renew_count: number;
  processed_by_name: string;
  returned_to_name: string | null;
  return_condition: string;
  fine_amount: string;
  fine_paid: boolean;
  fine_waived: boolean;
  current_fine: string;
  currency: string;
}

export interface Reservation {
  id: number;
  book: number;
  book_title: string;
  book_code: string;
  member_name: string;
  member_library_id: string;
  copy_code: string | null;
  location: string | null;
  request_date: string;
  status: string;
  status_display: string;
  ready_until: string | null;
  queue_position: number | null;
}

export interface DigitalResource {
  id: number;
  title: string;
  authors: string;
  resource_type: string;
  resource_type_display: string;
  categories: Category[];
  publisher: string;
  publication_year: number | null;
  description: string;
  keywords: string;
  has_file: boolean;
  original_filename: string;
  file_size: number;
  file_type: string;
  external_url: string;
  access_level: string;
  access_level_display: string;
  allowed_member_types: string[];
  allow_download: boolean;
  is_active: boolean;
  disabled_reason: string;
  uploaded_at: string;
  view_count: number;
  can_access: boolean;
}

export interface ReviewComment { id: number; author_name: string; message: string; decision: string; created_at: string }

export interface Publication {
  id: number;
  record_id: string | null;
  title: string;
  authors: string;
  abstract: string;
  keywords: string;
  kind: string;
  kind_display: string;
  department: string;
  has_file: boolean;
  original_filename: string;
  external_link: string;
  doi: string;
  visibility: string;
  status: string;
  status_display: string;
  rights_confirmed: boolean;
  submitter_name: string;
  reviewer_name: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  published_at: string | null;
  comments: ReviewComment[];
  is_owner: boolean;
}

export interface BlogPost {
  id: number;
  slug: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  category_display: string;
  tags: string;
  tag_list: string[];
  has_cover: boolean;
  status: string;
  status_display: string;
  moderation_note: string;
  author_name: string;
  author_department: string;
  comments_enabled: boolean;
  comment_count: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  is_owner: boolean;
}

export interface Notification { id: number; type: string; message: string; link: string; is_read: boolean; created_at: string }
