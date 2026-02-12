import { expect } from 'chai';
import { DateTimeTool } from '../../src/tools/DateTimeTool.js';

describe('DateTimeTool', () => {
  let tool: DateTimeTool;

  beforeEach(() => {
    tool = new DateTimeTool();
  });

  describe('getToolSpec', () => {
    it('should return valid tool spec', () => {
      const spec = tool.getToolSpec();
      expect(spec.name).to.equal('getDateAndTimeTool');
      expect(spec.description).to.be.a('string');
      expect(spec.inputSchema.json).to.be.a('string');
    });

    it('should have valid JSON schema', () => {
      const spec = tool.getToolSpec();
      const schema = JSON.parse(spec.inputSchema.json);
      expect(schema.type).to.equal('object');
      expect(schema.properties).to.be.an('object');
    });
  });

  describe('execute', () => {
    it('should return date and time information', async () => {
      const result = await tool.execute({});
      expect(result).to.have.property('date');
      expect(result).to.have.property('year');
      expect(result).to.have.property('month');
      expect(result).to.have.property('day');
      expect(result).to.have.property('dayOfWeek');
      expect(result).to.have.property('timezone');
      expect(result).to.have.property('formattedTime');
    });

    it('should return valid date format', async () => {
      const result = await tool.execute({});
      expect(result.date).to.match(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('should return valid year', async () => {
      const result = await tool.execute({});
      expect(result.year).to.be.a('number');
      expect(result.year).to.be.greaterThan(2020);
    });

    it('should return valid month', async () => {
      const result = await tool.execute({});
      expect(result.month).to.be.a('number');
      expect(result.month).to.be.within(1, 12);
    });

    it('should return valid day', async () => {
      const result = await tool.execute({});
      expect(result.day).to.be.a('number');
      expect(result.day).to.be.within(1, 31);
    });

    it('should return valid day of week', async () => {
      const result = await tool.execute({});
      const validDays = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
      expect(validDays).to.include(result.dayOfWeek);
    });
  });
});
