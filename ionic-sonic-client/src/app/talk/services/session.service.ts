import { Injectable } from '@angular/core';
import { SessionStorage } from '@sonic/client';

/**
 * Angular service wrapper for SessionStorage
 * 
 * Provides Angular dependency injection for the framework-agnostic
 * SessionStorage class from @sonic/client.
 */
@Injectable({
  providedIn: 'root'
})
export class SessionService extends SessionStorage {
  constructor() {
    super('sonicSessionId');
  }
}
