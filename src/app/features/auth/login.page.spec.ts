import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Login } from './login';

describe('Login page', () => {
  it('has no quick fill buttons and no company name', () => {
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.textContent).toContain('Sign in');
    expect(page.textContent).not.toMatch(/quick fill/i);
    expect(page.textContent).not.toMatch(/amazing/i);
    expect(page.querySelectorAll('.login__dev-btn').length).toBe(0);
    expect(page.querySelectorAll('.login-public__links a').length).toBeGreaterThan(0);
  });
});
