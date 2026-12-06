// Entry point.
// Inside the Penguin Buddy app there is nothing to sign in to: it is your own computer, so open straight away.
// In a browser, show the login screen until someone is signed in.
import { currentUser } from './auth.js';

if (window.penguinApp?.embedded || currentUser()) import('./app.js');
else import('./login.js');
