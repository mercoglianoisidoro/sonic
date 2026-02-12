import { expect } from 'chai';
import { WeatherTool } from '../../src/tools/WeatherTool.js';

describe('WeatherTool', () => {
  let tool: WeatherTool;

  beforeEach(() => {
    tool = new WeatherTool();
  });

  describe('getToolSpec', () => {
    it('should return valid tool spec', () => {
      const spec = tool.getToolSpec();
      expect(spec.name).to.equal('getWeatherTool');
      expect(spec.description).to.be.a('string');
      expect(spec.inputSchema.json).to.be.a('string');
    });

    it('should have valid JSON schema with required fields', () => {
      const spec = tool.getToolSpec();
      const schema = JSON.parse(spec.inputSchema.json);
      expect(schema.type).to.equal('object');
      expect(schema.properties).to.have.property('latitude');
      expect(schema.properties).to.have.property('longitude');
      expect(schema.required).to.deep.equal(['latitude', 'longitude']);
    });
  });

  describe('execute', () => {
    it('should throw error for invalid latitude', async () => {
      try {
        await tool.execute({ latitude: 'invalid', longitude: '0' });
        expect.fail('Should have thrown error');
      } catch (error: any) {
        expect(error.message).to.include('Invalid input');
      }
    });

    it('should throw error for invalid longitude', async () => {
      try {
        await tool.execute({ latitude: '0', longitude: 'invalid' });
        expect.fail('Should have thrown error');
      } catch (error: any) {
        expect(error.message).to.include('Invalid input');
      }
    });

    it('should fetch weather data for valid coordinates', async function() {
      this.timeout(10000); // API call may take time
      
      const result = await tool.execute({ 
        latitude: '48.8566', 
        longitude: '2.3522' 
      });
      
      expect(result).to.have.property('weather_data');
      expect(result.weather_data).to.have.property('current_weather');
    });

    it('should handle numeric coordinates', async function() {
      this.timeout(10000);
      
      const result = await tool.execute({ 
        latitude: 48.8566, 
        longitude: 2.3522 
      });
      
      expect(result).to.have.property('weather_data');
    });
  });
});
