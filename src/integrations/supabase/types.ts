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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      assistant_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          restaurant_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          restaurant_id: string
          role: string
          user_id?: string | null
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          restaurant_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_messages_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          record_id: string | null
          restaurant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          record_id?: string | null
          restaurant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          record_id?: string | null
          restaurant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_jobs: {
        Row: {
          campaign_id: string | null
          channel: string
          created_at: string
          dedupe_key: string
          due_at: string
          id: string
          message: string
          restaurant_id: string
          status: string
          user_id: string
          workflow_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          channel?: string
          created_at?: string
          dedupe_key: string
          due_at: string
          id?: string
          message: string
          restaurant_id: string
          status?: string
          user_id: string
          workflow_id?: string | null
        }
        Update: {
          campaign_id?: string | null
          channel?: string
          created_at?: string
          dedupe_key?: string
          due_at?: string
          id?: string
          message?: string
          restaurant_id?: string
          status?: string
          user_id?: string
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_jobs_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_jobs_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_jobs_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          channel: string
          created_at: string
          id: string
          message: string
          name: string
          restaurant_id: string
          scheduled_at: string | null
          segment: string
          status: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          created_at?: string
          id?: string
          message?: string
          name: string
          restaurant_id: string
          scheduled_at?: string | null
          segment?: string
          status?: string
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          message?: string
          name?: string
          restaurant_id?: string
          scheduled_at?: string | null
          segment?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          birthday: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          marketing_consent: boolean
          phone: string
          privacy_consent: boolean
          restaurant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          birthday?: string | null
          created_at?: string
          email: string
          full_name: string
          id?: string
          marketing_consent?: boolean
          phone: string
          privacy_consent?: boolean
          restaurant_id: string
          user_id: string
        }
        Update: {
          birthday?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          marketing_consent?: boolean
          phone?: string
          privacy_consent?: boolean
          restaurant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          comment: string
          created_at: string
          id: string
          order_id: string
          rating: number
          restaurant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string
          created_at?: string
          id?: string
          order_id: string
          rating: number
          restaurant_id: string
          user_id: string
        }
        Update: {
          comment?: string
          created_at?: string
          id?: string
          order_id?: string
          rating?: number
          restaurant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_products: {
        Row: {
          allergens: string[]
          available: boolean
          category: string
          created_at: string
          description: string
          dietary: string[]
          id: string
          image_url: string
          ingredients: string[]
          name: string
          price: number
          restaurant_id: string
        }
        ComputedFields: never
        Insert: {
          allergens?: string[]
          available?: boolean
          category: string
          created_at?: string
          description?: string
          dietary?: string[]
          id?: string
          image_url?: string
          ingredients?: string[]
          name: string
          price: number
          restaurant_id: string
        }
        Update: {
          allergens?: string[]
          available?: boolean
          category?: string
          created_at?: string
          description?: string
          dietary?: string[]
          id?: string
          image_url?: string
          ingredients?: string[]
          name?: string
          price?: number
          restaurant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_products_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      message_logs: {
        Row: {
          created_at: string
          dedupe_key: string
          id: string
          message: string
          restaurant_id: string
          status: string
          user_id: string
          workflow_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key: string
          id?: string
          message: string
          restaurant_id: string
          status?: string
          user_id: string
          workflow_id?: string | null
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          id?: string
          message?: string
          restaurant_id?: string
          status?: string
          user_id?: string
          workflow_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_logs_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_logs_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          completed_at: string | null
          created_at: string
          discount: number
          id: string
          items: NonNullable<Json>
          number: number
          restaurant_id: string
          reward_id: string | null
          status: string
          subtotal: number
          table_number: string
          total: number
          user_id: string | null
          request_key: string | null
          cart_hash: string | null
          shift_id: string | null
          created_by: string | null
          payment_method: string | null
          customer_name: string
          prep_minutes: number | null
          accepted_at: string | null
          ready_at: string | null
          accepted_by: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          request_key?: string | null
          cart_hash?: string | null
          shift_id?: string | null
          created_by?: string | null
          payment_method?: string | null
          customer_name?: string
          prep_minutes?: number | null
          accepted_at?: string | null
          ready_at?: string | null
          accepted_by?: string | null
          created_at?: string
          discount?: number
          id?: string
          items: NonNullable<Json>
          number?: never
          restaurant_id: string
          reward_id?: string | null
          status?: string
          subtotal?: number
          table_number?: string
          total: number
          user_id?: string | null
        }
        Update: {
          completed_at?: string | null
          request_key?: string | null
          cart_hash?: string | null
          shift_id?: string | null
          created_by?: string | null
          payment_method?: string | null
          customer_name?: string
          prep_minutes?: number | null
          accepted_at?: string | null
          ready_at?: string | null
          accepted_by?: string | null
          created_at?: string
          discount?: number
          id?: string
          items?: NonNullable<Json>
          number?: never
          restaurant_id?: string
          reward_id?: string | null
          status?: string
          subtotal?: number
          table_number?: string
          total?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_reward_id_fkey"
            columns: ["reward_id"]
            isOneToOne: false
            referencedRelation: "rewards"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          birthday: string | null
          created_at: string
          full_name: string
          id: string
          marketing_consent: boolean
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          birthday?: string | null
          created_at?: string
          full_name?: string
          id: string
          marketing_consent?: boolean
          phone?: string | null
        }
        Update: {
          birthday?: string | null
          created_at?: string
          full_name?: string
          id?: string
          marketing_consent?: boolean
          phone?: string | null
        }
        Relationships: []
      }
      qr_codes: {
        Row: {
          active: boolean
          created_at: string
          id: string
          kind: string
          name: string
          restaurant_id: string
          scans: number
          table_label: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          kind?: string
          name: string
          restaurant_id: string
          scans?: number
          table_label?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          kind?: string
          name?: string
          restaurant_id?: string
          scans?: number
          table_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "qr_codes_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      qr_scans: {
        Row: {
          created_at: string
          id: string
          qr_id: string
          restaurant_id: string
          scan_hour: string
          session_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          qr_id: string
          restaurant_id: string
          scan_hour?: string
          session_key: string
        }
        Update: {
          created_at?: string
          id?: string
          qr_id?: string
          restaurant_id?: string
          scan_hour?: string
          session_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "qr_scans_qr_id_fkey"
            columns: ["qr_id"]
            isOneToOne: false
            referencedRelation: "qr_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_scans_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      refunds: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          order_id: string
          payment_method: string
          reason: string
          restaurant_id: string
          shift_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          order_id: string
          payment_method: string
          reason: string
          restaurant_id: string
          shift_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          order_id?: string
          payment_method?: string
          reason?: string
          restaurant_id?: string
          shift_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_conversions: {
        Row: {
          created_at: string
          expires_at: string
          friend_user_id: string
          id: string
          qualified_at: string | null
          qualifying_order_id: string | null
          referral_id: string
          restaurant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          friend_user_id: string
          id?: string
          qualified_at?: string | null
          qualifying_order_id?: string | null
          referral_id: string
          restaurant_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          friend_user_id?: string
          id?: string
          qualified_at?: string | null
          qualifying_order_id?: string | null
          referral_id?: string
          restaurant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_conversions_qualifying_order_id_fkey"
            columns: ["qualifying_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_conversions_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_conversions_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          code: string
          created_at: string
          id: string
          restaurant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string
          created_at?: string
          id?: string
          restaurant_id: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          restaurant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      request_limits: {
        Row: {
          action: string
          count: number
          hour: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          count?: number
          hour?: string
          user_id: string
        }
        Update: {
          action?: string
          count?: number
          hour?: string
          user_id?: string
        }
        Relationships: []
      }
      restaurants: {
        Row: {
          address: string
          assistant_enabled: boolean
          birthday_enabled: boolean
          birthday_title: string
          created_at: string
          currency: string
          friend_title: string
          id: string
          language: string
          name: string
          opening_hours: string
          owner_id: string | null
          phone: string
          privacy_policy: string
          referral_days: number
          referral_max: number
          referral_minimum: number
          referral_title: string
          review_url: string | null
          reward_days: number
          slug: string
          terms: string
          timezone: string
          welcome_title: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          assistant_enabled?: boolean
          birthday_enabled?: boolean
          birthday_title?: string
          created_at?: string
          currency?: string
          friend_title?: string
          id?: string
          language?: string
          name: string
          opening_hours?: string
          owner_id?: string | null
          phone?: string
          privacy_policy?: string
          referral_days?: number
          referral_max?: number
          referral_minimum?: number
          referral_title?: string
          review_url?: string | null
          reward_days?: number
          slug: string
          terms?: string
          timezone?: string
          welcome_title?: string
        }
        Update: {
          address?: string
          assistant_enabled?: boolean
          birthday_enabled?: boolean
          birthday_title?: string
          created_at?: string
          currency?: string
          friend_title?: string
          id?: string
          language?: string
          name?: string
          opening_hours?: string
          owner_id?: string | null
          phone?: string
          privacy_policy?: string
          referral_days?: number
          referral_max?: number
          referral_minimum?: number
          referral_title?: string
          review_url?: string | null
          reward_days?: number
          slug?: string
          terms?: string
          timezone?: string
          welcome_title?: string
        }
        Relationships: []
      }
      restaurant_staff: {
        Row: {
          id: string
          restaurant_id: string
          email: string | null
          display_name: string | null
          active: boolean
          user_id: string | null
          role: string
          invited_by: string | null
          created_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          restaurant_id: string
          email?: string | null
          display_name?: string | null
          active?: boolean
          user_id?: string | null
          role?: string
          invited_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          restaurant_id?: string
          email?: string | null
          display_name?: string | null
          active?: boolean
          user_id?: string | null
          role?: string
          invited_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_staff_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          id: string
          restaurant_id: string
          user_id: string | null
          staff_id: string | null
          status: string
          opened_at: string
          closed_at: string | null
          opening_cash: number
          closing_cash: number | null
          expected_total: number | null
          order_count: number
          notes: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          restaurant_id: string
          user_id?: string | null
          staff_id?: string | null
          status?: string
          opened_at?: string
          closed_at?: string | null
          opening_cash?: number
          closing_cash?: number | null
          expected_total?: number | null
          order_count?: number
          notes?: string
          created_at?: string
        }
        Update: {
          id?: string
          restaurant_id?: string
          user_id?: string | null
          staff_id?: string | null
          status?: string
          opened_at?: string
          closed_at?: string | null
          opening_cash?: number
          closing_cash?: number | null
          expected_total?: number | null
          order_count?: number
          notes?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_invite_links: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          last_used_at: string | null
          max_uses: number
          restaurant_id: string
          revoked_at: string | null
          role: string
          token_hash: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          last_used_at?: string | null
          max_uses?: number
          restaurant_id: string
          revoked_at?: string | null
          role?: string
          token_hash: string
          use_count?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          last_used_at?: string | null
          max_uses?: number
          restaurant_id?: string
          revoked_at?: string | null
          role?: string
          token_hash?: string
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "staff_invite_links_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      rewards: {
        Row: {
          code: string
          created_at: string
          description: string
          expires_at: string
          id: string
          kind: string
          offer_type: string
          offer_value: number
          product_id: string | null
          redeemed_at: string | null
          redeemed_order_id: string | null
          restaurant_id: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string
          created_at?: string
          description?: string
          expires_at: string
          id?: string
          kind?: string
          offer_type?: string
          offer_value?: number
          product_id?: string | null
          redeemed_at?: string | null
          redeemed_order_id?: string | null
          restaurant_id: string
          title: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string
          expires_at?: string
          id?: string
          kind?: string
          offer_type?: string
          offer_value?: number
          product_id?: string | null
          redeemed_at?: string | null
          redeemed_order_id?: string | null
          restaurant_id?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rewards_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "menu_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rewards_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          active: boolean
          channel: string
          created_at: string
          delay_days: number
          id: string
          message: string
          name: string
          restaurant_id: string
          trigger_name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          channel?: string
          created_at?: string
          delay_days?: number
          id?: string
          message?: string
          name: string
          restaurant_id: string
          trigger_name?: string
        }
        Update: {
          active?: boolean
          channel?: string
          created_at?: string
          delay_days?: number
          id?: string
          message?: string
          name?: string
          restaurant_id?: string
          trigger_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflows_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_staff_invites: { Args: Record<string, never>; Returns: number }
      accept_order: { Args: { order_id: string; minutes: number }; Returns: string }
      place_guest_order: {
        Args: {
          restaurant_slug: string
          qr_id?: string
          table_label?: string
          customer_label?: string
          cart?: Json
          request_key?: string
        }
        Returns: { id: string; number: number }[]
      }
      get_order_status: {
        Args: { order_id: string }
        Returns: {
          number: number
          status: string
          prep_minutes: number | null
          accepted_at: string | null
          ready_at: string | null
          table_number: string
          total: number
          restaurant_name: string
          currency: string
          created_at: string
          cancel_reason: string | null
        }[]
      }
      open_shift: { Args: { rid: string; opening?: number }; Returns: string }
      close_shift: {
        Args: { sid: string; closing: number; shift_notes?: string }
        Returns: undefined
      }
      place_pos_order: {
        Args: {
          rid: string
          cart: Json
          table_label: string
          customer_label: string
          payment: string
          sid: string
        }
        Returns: number
      }
      refund_order: {
        Args: {
          oid: string
          refund_amount: number
          refund_reason: string
          refund_payment: string
        }
        Returns: string
      }
      create_staff_invite_link: {
        Args: {
          rid: string
          invite_token_hash: string
          valid_minutes?: number
          invite_max_uses?: number
        }
        Returns: string
      }
      revoke_staff_invite_link: { Args: { link_id: string }; Returns: undefined }
      redeem_staff_invite_link: {
        Args: { invite_token_hash: string }
        Returns: { restaurant_id: string; restaurant_name: string }[]
      }
      apply_order_reward: {
        Args: { oid: string; reward_code: string }
        Returns: number
      }
      consume_request: { Args: { action_name: string }; Returns: boolean }
      delete_customer_data: { Args: { rid: string }; Returns: undefined }
      get_public_restaurant: {
        Args: { restaurant_slug?: string; rid?: string }
        Returns: {
          address: string
          assistant_enabled: boolean
          currency: string
          id: string
          language: string
          name: string
          opening_hours: string
          phone: string
          privacy_policy: string
          referral_days: number
          referral_max: number
          referral_minimum: number
          review_url: string
          reward_days: number
          slug: string
          terms: string
          welcome_title: string
        }[]
      }
      get_qr_table_label: {
        Args: { qid?: string; rid: string }
        Returns: string
      }
      issue_reward: {
        Args: {
          days: number
          offer: string
          pid: string
          reward_description: string
          reward_title: string
          rid: string
          uid: string
          value: number
        }
        Returns: undefined
      }
      place_order: {
        Args: { cart: Json; request_key?: string | undefined; rid: string; table_label: string }
        Returns: number
      }
      process_loyalty_jobs: { Args: { target_rid?: string }; Returns: number }
      record_qr_scan: {
        Args: { qid?: string; rid: string; session_id?: string }
        Returns: string
      }
      redeem_reward: { Args: { reward_code: string }; Returns: boolean }
      register_loyalty: {
        Args: {
          customer_birthday?: string
          customer_email: string
          customer_name: string
          customer_phone: string
          marketing?: boolean
          referral_code?: string
          rid: string
        }
        Returns: string
      }
      retry_loyalty_job: { Args: { jid: string }; Returns: boolean }
      schedule_campaign: { Args: { cid: string }; Returns: number }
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
