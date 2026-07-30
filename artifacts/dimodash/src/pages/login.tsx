import { useState } from "react";
import { useLogin } from "@workspace/api-client-react";
import { useLocation } from "wouter";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    login.mutate(
      { data: { email, password } },
      {
        onSuccess: () => {
          setLocation("/");
        },
        onError: () => {
          setError("Invalid credentials. Use director@dimora.com / dimora2026 or an area VP account.");
        },
      }
    );
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30">
      <div className="w-full max-w-md p-8 space-y-8 bg-card border rounded-xl shadow-lg">
        <div className="text-center space-y-2">
          <div className="mx-auto bg-primary/10 w-12 h-12 rounded-lg flex items-center justify-center mb-4">
            <Activity className="h-6 w-6 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Dimora Hotels</h1>
          <p className="text-muted-foreground text-sm">Guest Experience Command Center</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {error && <div className="p-3 text-sm text-rose-600 bg-rose-50 rounded-md border border-rose-100">{error}</div>}
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Email address</label>
              <Input 
                type="email" 
                required 
                value={email} 
                onChange={(e) => setEmail(e.target.value)} 
                placeholder="director@dimora.com" 
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Password</label>
              </div>
              <Input 
                type="password" 
                required 
                value={password} 
                onChange={(e) => setPassword(e.target.value)} 
                placeholder="••••••••" 
              />
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={login.isPending}>
            {login.isPending ? "Authenticating..." : "Sign in to Dashboard"}
          </Button>
        </form>

        <div className="text-center text-xs text-muted-foreground pt-4 border-t">
          Demo Accounts: director@dimora.com / dimora2026 <br />
          gulf.vp / levant.vp / europe.vp @dimora.com — dimora2026
        </div>
      </div>
    </div>
  );
}