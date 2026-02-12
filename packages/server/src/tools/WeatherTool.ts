/**
 * @fileoverview Weather Tool for SonicAgent
 * Fetches weather data from Open-Meteo API
 */

import { SonicTool, ToolSpec, ToolResult } from "./ToolInterface.js";

/**
 * Tool that fetches current weather data based on coordinates
 */
export class WeatherTool implements SonicTool {
  getToolSpec(): ToolSpec {
    return {
      name: "getWeatherTool",
      description: "Get the current weather for a given location, based on its WGS84 coordinates.",
      inputSchema: {
        json: JSON.stringify({
          type: "object",
          properties: {
            latitude: {
              type: "string",
              description: "Geographical WGS84 latitude of the location."
            },
            longitude: {
              type: "string",
              description: "Geographical WGS84 longitude of the location."
            }
          },
          required: ["latitude", "longitude"]
        })
      }
    };
  }

  async execute(input: any): Promise<ToolResult> {
    const latitude = parseFloat(input.latitude);
    const longitude = parseFloat(input.longitude);
    
    if (isNaN(latitude) || isNaN(longitude)) {
      throw new Error('Invalid input: latitude and longitude must be valid numbers');
    }

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`;

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'SonicAgent/1.0',
          'Accept': 'application/json'
        }
      });
      
      if (!response.ok) {
        throw new Error(`Weather API error: ${response.status}`);
      }
      
      const weatherData = await response.json();
      return { weather_data: weatherData };
    } catch (error) {
      console.error('Error fetching weather data:', error);
      throw error;
    }
  }
}
