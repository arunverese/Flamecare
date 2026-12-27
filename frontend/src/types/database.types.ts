export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "user" | "admin";
export type ContactMethod = "whatsapp" | "phone" | "email";
export type RequestSource = "website" | "whatsapp" | "phone" | "referral" | "manual";
export type RequestType =
  | "new_installation"
  | "site_assessment"
  | "service_support"
  | "other";
export type PropertyType =
  | "independent_home"
  | "villa"
  | "apartment_flat"
  | "apartment_project"
  | "other";
export type RequestStatus =
  | "received"
  | "under_review"
  | "contacted"
  | "site_visit_scheduled"
  | "in_progress"
  | "completed"
  | "closed";
export type EnquiryStatus = "new" | "reviewed" | "closed";
export type ActivityEventType =
  | "request_created"
  | "status_changed"
  | "admin_note_added"
  | "follow_up_set"
  | "attachment_uploaded"
  | "feedback_submitted"
  | "request_archived";

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          role: UserRole;
          full_name: string | null;
          email: string | null;
          avatar_url: string | null;
          phone: string | null;
          preferred_contact_method: ContactMethod | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          role?: UserRole;
          full_name?: string | null;
          email?: string | null;
          avatar_url?: string | null;
          phone?: string | null;
          preferred_contact_method?: ContactMethod | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          role?: UserRole;
          full_name?: string | null;
          email?: string | null;
          avatar_url?: string | null;
          phone?: string | null;
          preferred_contact_method?: ContactMethod | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      installation_requests: {
        Row: {
          id: string;
          reference_number: string;
          customer_id: string;
          source: RequestSource;
          request_type: RequestType;
          property_type: PropertyType;
          property_name: string | null;
          address: string;
          locality: string;
          city: string;
          message: string | null;
          preferred_contact_method: ContactMethod | null;
          preferred_contact_time: string | null;
          contact_consent: boolean;
          status: RequestStatus;
          follow_up_at: string | null;
          submitted_at: string;
          contacted_at: string | null;
          last_status_changed_at: string;
          created_at: string;
          updated_at: string;
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          reference_number?: string;
          customer_id: string;
          source?: RequestSource;
          request_type: RequestType;
          property_type: PropertyType;
          property_name?: string | null;
          address: string;
          locality: string;
          city?: string;
          message?: string | null;
          preferred_contact_method?: ContactMethod | null;
          preferred_contact_time?: string | null;
          contact_consent: boolean;
          status?: RequestStatus;
          follow_up_at?: string | null;
          submitted_at?: string;
          contacted_at?: string | null;
          last_status_changed_at?: string;
          created_at?: string;
          updated_at?: string;
          archived_at?: string | null;
        };
        Update: {
          id?: string;
          reference_number?: string;
          customer_id?: string;
          source?: RequestSource;
          request_type?: RequestType;
          property_type?: PropertyType;
          property_name?: string | null;
          address?: string;
          locality?: string;
          city?: string;
          message?: string | null;
          preferred_contact_method?: ContactMethod | null;
          preferred_contact_time?: string | null;
          contact_consent?: boolean;
          status?: RequestStatus;
          follow_up_at?: string | null;
          submitted_at?: string;
          contacted_at?: string | null;
          last_status_changed_at?: string;
          created_at?: string;
          updated_at?: string;
          archived_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "installation_requests_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      request_attachments: {
        Row: {
          id: string;
          request_id: string;
          uploaded_by: string;
          storage_path: string;
          original_filename: string | null;
          mime_type: string;
          file_size_bytes: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          uploaded_by: string;
          storage_path: string;
          original_filename?: string | null;
          mime_type: string;
          file_size_bytes: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          request_id?: string;
          uploaded_by?: string;
          storage_path?: string;
          original_filename?: string | null;
          mime_type?: string;
          file_size_bytes?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "request_attachments_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "installation_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "request_attachments_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      request_activity: {
        Row: {
          id: string;
          request_id: string;
          actor_id: string | null;
          event_type: ActivityEventType;
          old_status: string | null;
          new_status: string | null;
          note: string | null;
          is_internal: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          actor_id?: string | null;
          event_type: ActivityEventType;
          old_status?: string | null;
          new_status?: string | null;
          note?: string | null;
          is_internal?: boolean;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "request_activity_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "installation_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      feedback: {
        Row: {
          id: string;
          request_id: string;
          customer_id: string;
          rating: number;
          comment: string | null;
          testimonial_consent: boolean;
          is_public: boolean;
          approved_by: string | null;
          approved_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          customer_id: string;
          rating: number;
          comment?: string | null;
          testimonial_consent?: boolean;
          is_public?: boolean;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          is_public?: boolean;
          approved_by?: string | null;
          approved_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "feedback_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: true;
            referencedRelation: "installation_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      general_enquiries: {
        Row: {
          id: string;
          full_name: string;
          email: string | null;
          phone: string | null;
          message: string;
          status: EnquiryStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          full_name: string;
          email?: string | null;
          phone?: string | null;
          message: string;
          status?: EnquiryStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: EnquiryStatus;
          updated_at?: string;
        };
        Relationships: [];
      };
      business_settings: {
        Row: {
          id: string;
          singleton_key: boolean;
          business_name: string;
          support_email: string;
          whatsapp_number: string;
          service_areas: Json;
          support_hours: string | null;
          service_descriptions: Json;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          singleton_key?: boolean;
          business_name: string;
          support_email: string;
          whatsapp_number: string;
          service_areas?: Json;
          support_hours?: string | null;
          service_descriptions?: Json;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          business_name?: string;
          support_email?: string;
          whatsapp_number?: string;
          service_areas?: Json;
          support_hours?: string | null;
          service_descriptions?: Json;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      public_testimonials: {
        Row: {
          id: string;
          rating: number;
          comment: string | null;
          display_name: string;
          locality: string;
          property_type: PropertyType;
          approved_at: string | null;
          created_at: string;
        };
        Relationships: [];
      };
      public_business_settings: {
        Row: {
          business_name: string;
          support_email: string;
          whatsapp_number: string;
          service_areas: Json;
          support_hours: string | null;
          service_descriptions: Json;
          updated_at: string;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      admin_set_user_role: {
        Args: { target_user_id: string; new_role: UserRole };
        Returns: Database["public"]["Tables"]["profiles"]["Row"];
      };
      admin_add_request_note: {
        Args: { p_request_id: string; p_note: string; p_is_internal?: boolean };
        Returns: Database["public"]["Tables"]["request_activity"]["Row"];
      };
      admin_get_analytics_summary: {
        Args: { p_start_date?: string; p_end_date?: string };
        Returns: Json;
      };
      admin_export_customer_data: {
        Args: { p_customer_id: string };
        Returns: Json;
      };
    };
  };
}
