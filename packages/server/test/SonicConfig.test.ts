import { expect } from 'chai';
import { SonicConfig } from '../src/SonicConfig.js';
import { writeFileSync, mkdirSync, rmSync } from 'fs';
import { join } from 'path';

describe('SonicConfig', () => {
  const testConfigDir = '/tmp/sonic-test-config';

  beforeEach(() => {
    mkdirSync(testConfigDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testConfigDir, { recursive: true, force: true });
  });

  describe('constructor', () => {
    it('should load valid config and system prompt', () => {
      const config = {
        aws: { profile: 'default', region: 'us-east-1' },
        tools: { builtin: ['datetime'] }
      };
      const systemPrompt = 'You are a helpful assistant.';

      writeFileSync(join(testConfigDir, 'config.json'), JSON.stringify(config));
      writeFileSync(join(testConfigDir, 'system-prompt.md'), systemPrompt);

      const sonicConfig = new SonicConfig(testConfigDir);
      expect(sonicConfig.getConfig()).to.deep.equal(config);
      expect(sonicConfig.getSystemPrompt()).to.equal(systemPrompt);
    });

    it('should throw error if config.json is missing', () => {
      expect(() => new SonicConfig(testConfigDir)).to.throw();
    });

    it('should throw error if config.json is invalid JSON', () => {
      writeFileSync(join(testConfigDir, 'config.json'), 'invalid json');
      expect(() => new SonicConfig(testConfigDir)).to.throw();
    });
  });

  describe('getConfig', () => {
    it('should return config data', () => {
      const config = { aws: { region: 'us-west-2' } };
      writeFileSync(join(testConfigDir, 'config.json'), JSON.stringify(config));
      writeFileSync(join(testConfigDir, 'system-prompt.md'), 'test');

      const sonicConfig = new SonicConfig(testConfigDir);
      expect(sonicConfig.getConfig()).to.deep.equal(config);
    });
  });

  describe('getSystemPrompt', () => {
    it('should return system prompt', () => {
      const prompt = 'Custom system prompt';
      writeFileSync(join(testConfigDir, 'config.json'), '{}');
      writeFileSync(join(testConfigDir, 'system-prompt.md'), prompt);

      const sonicConfig = new SonicConfig(testConfigDir);
      expect(sonicConfig.getSystemPrompt()).to.equal(prompt);
    });
  });

  describe('getAWSConfig', () => {
    it('should return AWS config with profile and region', () => {
      const config = { aws: { profile: 'my-profile', region: 'eu-west-1' } };
      writeFileSync(join(testConfigDir, 'config.json'), JSON.stringify(config));
      writeFileSync(join(testConfigDir, 'system-prompt.md'), 'test');

      const sonicConfig = new SonicConfig(testConfigDir);
      const awsConfig = sonicConfig.getAWSConfig();
      expect(awsConfig.profile).to.equal('my-profile');
      expect(awsConfig.region).to.equal('eu-west-1');
    });

    it('should return undefined values if no AWS config', () => {
      writeFileSync(join(testConfigDir, 'config.json'), '{}');
      writeFileSync(join(testConfigDir, 'system-prompt.md'), 'test');

      const sonicConfig = new SonicConfig(testConfigDir);
      const awsConfig = sonicConfig.getAWSConfig();
      expect(awsConfig.profile).to.be.undefined;
      expect(awsConfig.region).to.be.undefined;
    });
  });

  describe('configDir', () => {
    it('should return config directory path', () => {
      writeFileSync(join(testConfigDir, 'config.json'), '{}');
      writeFileSync(join(testConfigDir, 'system-prompt.md'), 'test');

      const sonicConfig = new SonicConfig(testConfigDir);
      expect(sonicConfig.configDir).to.equal(testConfigDir);
    });
  });
});
