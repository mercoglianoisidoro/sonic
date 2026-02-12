import { expect } from 'chai';
import type { ToolSpec, ToolResult, SonicTool } from '../../src/tools/ToolInterface.js';

describe('Tool Interface', () => {
  describe('ToolSpec', () => {
    it('should accept valid tool spec', () => {
      const spec: ToolSpec = {
        name: 'test_tool',
        description: 'A test tool',
        inputSchema: {
          json: JSON.stringify({ type: 'object', properties: {} })
        }
      };
      expect(spec.name).to.equal('test_tool');
      expect(spec.description).to.equal('A test tool');
      expect(spec.inputSchema.json).to.be.a('string');
    });
  });

  describe('ToolResult', () => {
    it('should accept any key-value pairs', () => {
      const result: ToolResult = {
        status: 'success',
        data: { value: 42 }
      };
      expect(result.status).to.equal('success');
      expect(result.data).to.deep.equal({ value: 42 });
    });
  });

  describe('SonicTool Implementation', () => {
    it('should implement required methods', async () => {
      const mockTool: SonicTool = {
        getToolSpec: () => ({
          name: 'mock_tool',
          description: 'Mock tool',
          inputSchema: { json: '{}' }
        }),
        execute: async (input: any) => ({ result: 'success' })
      };

      const spec = mockTool.getToolSpec();
      expect(spec.name).to.equal('mock_tool');

      const result = await mockTool.execute({});
      expect(result.result).to.equal('success');
    });

    it('should support optional terminate method', async () => {
      const mockTool: SonicTool = {
        getToolSpec: () => ({
          name: 'mock_tool',
          description: 'Mock tool',
          inputSchema: { json: '{}' }
        }),
        execute: async (input: any) => ({ result: 'success' }),
        terminate: async () => {}
      };

      expect(mockTool.terminate).to.be.a('function');
      await mockTool.terminate!();
    });
  });
});
