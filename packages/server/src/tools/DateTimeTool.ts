/**
 * @fileoverview Date and Time Tool for SonicAgent
 * Provides current date and time information
 */

import { SonicTool, ToolSpec, ToolResult } from "./ToolInterface.js";
import { DEFAULT_TIMEZONE, DEFAULT_LOCALE } from "../consts.js";

/**
 * Tool that provides current date and time information
 */
export class DateTimeTool implements SonicTool {
  getToolSpec(): ToolSpec {
    return {
      name: "getDateAndTimeTool",
      description: "Get information about the current date and time.",
      inputSchema: {
        json: JSON.stringify({
          type: "object",
          properties: {},
          required: []
        })
      }
    };
  }

  async execute(input: any): Promise<ToolResult> {
    const date = new Date().toLocaleString(DEFAULT_LOCALE, { timeZone: DEFAULT_TIMEZONE });
    const pstDate = new Date(date);
    
    return {
      date: pstDate.toISOString().split('T')[0],
      year: pstDate.getFullYear(),
      month: pstDate.getMonth() + 1,
      day: pstDate.getDate(),
      dayOfWeek: pstDate.toLocaleString(DEFAULT_LOCALE, { weekday: 'long' }).toUpperCase(),
      timezone: "PST",
      formattedTime: pstDate.toLocaleTimeString(DEFAULT_LOCALE, {
        hour12: true,
        hour: '2-digit',
        minute: '2-digit'
      })
    };
  }
}
