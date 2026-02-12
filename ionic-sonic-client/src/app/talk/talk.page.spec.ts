import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TalkPage } from './talk.page';

describe('TalkPage', () => {
  let component: TalkPage;
  let fixture: ComponentFixture<TalkPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(TalkPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
