import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL || 'https://rhccjevdowkzpaudotqm.supabase.co'
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJoY2NqZXZkb3drenBhdWRvdHFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc1MjE1NjksImV4cCI6MjEwMzA5NzU2OX0.LrIs6OTfqV4vZLhcuyfF78ZLSxH2PqV0fa_mnjkUh84'

export const supabase = createClient(url, key)

export type Profile = {
  id: string
  email: string
  username?: string
  role: 'admin' | 'member'
  is_premium: boolean
  logo_url?: string | null
  created_at: string
}

export type EsimCode = { id: string; user_id: string; lpa: string; created_at: string }
