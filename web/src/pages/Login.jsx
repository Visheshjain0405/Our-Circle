import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, Sparkles, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Input } from '../components/common/Input';
import { Button } from '../components/common/Button';

export function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsLoading(true);
    try {
      await login(trimmedEmail, password);
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMessage(err.message || 'Invalid email or password.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col justify-center px-5 py-12 bg-circle-background">
      <div className="w-full max-w-sm mx-auto">
        {/* Brand header */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-3xl bg-circle-primary text-white flex items-center justify-center mx-auto mb-4 shadow-lg shadow-circle-primary/25">
            <Sparkles className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black text-circle-text-primary tracking-tight">Our Circle</h1>
          <p className="text-xs text-circle-text-secondary mt-1">
            Private space for our close circle of four friends
          </p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-3xl p-6 shadow-soft border border-circle-border-subtle/70">
          <h2 className="text-base font-bold text-circle-text-primary mb-4">Welcome back</h2>

          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-100 flex items-start gap-2.5 text-xs text-red-600 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Email"
              type="email"
              icon={Mail}
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />

            <Input
              label="Password"
              type="password"
              icon={Lock}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-2"
              isLoading={isLoading}
            >
              Sign In
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-circle-border-subtle/50 text-center text-xs text-circle-text-secondary">
            Don't have an account?{' '}
            <Link to="/signup" className="font-semibold text-circle-primary hover:underline">
              Create account
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
