export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      rca_corrections: {
        Row: {
          count: number
          created_at: string
          from_bucket: string | null
          from_category: string | null
          id: string
          keyword: string
          to_bucket: string | null
          to_category: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          count?: number
          created_at?: string
          from_bucket?: string | null
          from_category?: string | null
          id?: string
          keyword: string
          to_bucket?: string | null
          to_category?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          count?: number
          created_at?: string
          from_bucket?: string | null
          from_category?: string | null
          id?: string
          keyword?: string
          to_bucket?: string | null
          to_category?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      rca_export_history: {
        Row: {
          availability: number | null
          bucket: string | null
          category: string | null
          cell_id: string | null
          created_at: string
          details: string | null
          downtime: number | null
          fme: string | null
          high_level: string | null
          id: string
          network: string | null
          report_date: string
          site_id: string
          source: string | null
          state: string | null
          user_id: string | null
        }
        Insert: {
          availability?: number | null
          bucket?: string | null
          category?: string | null
          cell_id?: string | null
          created_at?: string
          details?: string | null
          downtime?: number | null
          fme?: string | null
          high_level?: string | null
          id?: string
          network?: string | null
          report_date: string
          site_id: string
          source?: string | null
          state?: string | null
          user_id?: string | null
        }
        Update: {
          availability?: number | null
          bucket?: string | null
          category?: string | null
          cell_id?: string | null
          created_at?: string
          details?: string | null
          downtime?: number | null
          fme?: string | null
          high_level?: string | null
          id?: string
          network?: string | null
          report_date?: string
          site_id?: string
          source?: string | null
          state?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      rca_fme_mappings: {
        Row: {
          created_at: string
          fme_name: string
          id: string
          site_id: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          fme_name: string
          id?: string
          site_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          fme_name?: string
          id?: string
          site_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      rca_learned_mappings: {
        Row: {
          bucket: string
          category: string
          count: number
          created_at: string
          id: string
          keyword: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          bucket: string
          category: string
          count?: number
          created_at?: string
          id?: string
          keyword: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          bucket?: string
          category?: string
          count?: number
          created_at?: string
          id?: string
          keyword?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      site_history: {
        Row: {
          bucket: string
          category: string
          created_at: string
          details: string | null
          fme: string | null
          id: string
          network: string | null
          report_date: string
          site_id: string
        }
        Insert: {
          bucket: string
          category: string
          created_at?: string
          details?: string | null
          fme?: string | null
          id?: string
          network?: string | null
          report_date?: string
          site_id: string
        }
        Update: {
          bucket?: string
          category?: string
          created_at?: string
          details?: string | null
          fme?: string | null
          id?: string
          network?: string | null
          report_date?: string
          site_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
