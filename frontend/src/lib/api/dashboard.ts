import { apiClient } from "./client";
import { VyOSResponse } from "@/lib/types/api";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface DashboardCard {
  id: string;
  type: string; // "interface-statistics", etc.
  column: number; // 0, 1, or 2
  position: number; // position within column
  span?: number; // how many columns this card spans (1, 2, or 3) - defaults to 1
  height?: number; // how many row-units tall this card is - defaults to standard
  config?: Record<string, unknown>; // card-specific configuration
}

export interface DashboardLayout {
  cards: DashboardCard[];
}

export interface DashboardLayoutResponse {
  layout: DashboardLayout | null;
  exists: boolean;
}

// ============================================================================
// API Service
// ============================================================================

class DashboardService {
  /**
   * Get the user's dashboard layout for the current instance
   */
  async getLayout(): Promise<DashboardLayoutResponse> {
    return apiClient.get<DashboardLayoutResponse>("/dashboard/layout");
  }

  /**
   * The user's permission level per feature group on the current instance
   */
  async getPermissions(): Promise<Record<string, string>> {
    return apiClient.get<Record<string, string>>("/vyos/permissions");
  }

  /**
   * Save the user's dashboard layout
   */
  async saveLayout(layout: DashboardLayout): Promise<VyOSResponse> {
    return apiClient.post("/dashboard/layout", { layout });
  }
}

export const dashboardService = new DashboardService();
