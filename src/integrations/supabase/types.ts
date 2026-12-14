export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      daily_logs: {
        Row: {
          created_at: string;
          log_date: string;
          mood: string | null;
          notes: string;
          on_period: boolean;
          period_status: boolean | null;
          symptoms: string[];
          updated_at: string;
          user_id: string;
          water_glasses: number;
        };
        Insert: {
          created_at?: string;
          log_date: string;
          mood?: string | null;
          notes?: string;
          on_period?: boolean;
          period_status?: boolean | null;
          symptoms?: string[];
          updated_at?: string;
          user_id: string;
          water_glasses?: number;
        };
        Update: {
          created_at?: string;
          log_date?: string;
          mood?: string | null;
          notes?: string;
          on_period?: boolean;
          period_status?: boolean | null;
          symptoms?: string[];
          updated_at?: string;
          user_id?: string;
          water_glasses?: number;
        };
        Relationships: [];
      };
      journal_entries: {
        Row: {
          client_entry_id: string | null;
          created_at: string;
          id: string;
          mood: string | null;
          text: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          client_entry_id?: string | null;
          created_at?: string;
          id?: string;
          mood?: string | null;
          text: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          client_entry_id?: string | null;
          created_at?: string;
          id?: string;
          mood?: string | null;
          text?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      movement_sessions: {
        Row: {
          activity_id: string;
          activity_name: string;
          category: string | null;
          client_session_id: string;
          completed_at: string;
          created_at: string;
          duration_seconds: number;
          id: string;
          session_date: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          activity_id: string;
          activity_name: string;
          category?: string | null;
          client_session_id: string;
          completed_at: string;
          created_at?: string;
          duration_seconds: number;
          id?: string;
          session_date: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          activity_id?: string;
          activity_name?: string;
          category?: string | null;
          client_session_id?: string;
          completed_at?: string;
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          session_date?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      nourish_plans: {
        Row: {
          breakfast: Json | null;
          created_at: string;
          dinner: Json | null;
          lunch: Json | null;
          plan_date: string;
          snack: Json | null;
          swaps: Json;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          breakfast?: Json | null;
          created_at?: string;
          dinner?: Json | null;
          lunch?: Json | null;
          plan_date: string;
          snack?: Json | null;
          swaps?: Json;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          breakfast?: Json | null;
          created_at?: string;
          dinner?: Json | null;
          lunch?: Json | null;
          plan_date?: string;
          snack?: Json | null;
          swaps?: Json;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      nourish_preferences: {
        Row: {
          allergies: string[];
          avoided_foods: string[];
          cooking_time: string | null;
          created_at: string;
          cuisines: string[];
          dietary_preference: string | null;
          liked_foods: string[];
          updated_at: string;
          user_id: string;
          wellness_goal: string | null;
        };
        Insert: {
          allergies?: string[];
          avoided_foods?: string[];
          cooking_time?: string | null;
          created_at?: string;
          cuisines?: string[];
          dietary_preference?: string | null;
          liked_foods?: string[];
          updated_at?: string;
          user_id: string;
          wellness_goal?: string | null;
        };
        Update: {
          allergies?: string[];
          avoided_foods?: string[];
          cooking_time?: string | null;
          created_at?: string;
          cuisines?: string[];
          dietary_preference?: string | null;
          liked_foods?: string[];
          updated_at?: string;
          user_id?: string;
          wellness_goal?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          cycle_length: string | null;
          dob: string | null;
          goals: string[];
          last_period: string | null;
          name: string;
          onboarding_complete: boolean;
          period_length: string | null;
          reminders: string | null;
          settings: Json;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          cycle_length?: string | null;
          dob?: string | null;
          goals?: string[];
          last_period?: string | null;
          name?: string;
          onboarding_complete?: boolean;
          period_length?: string | null;
          reminders?: string | null;
          settings?: Json;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          cycle_length?: string | null;
          dob?: string | null;
          goals?: string[];
          last_period?: string | null;
          name?: string;
          onboarding_complete?: boolean;
          period_length?: string | null;
          reminders?: string | null;
          settings?: Json;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
