import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
      loadComponent: () => import('./talk/talk.page').then( m => m.TalkPage)
  },
  {
    path: 'talk',
    loadComponent: () => import('./talk/talk.page').then( m => m.TalkPage)
  },
];
