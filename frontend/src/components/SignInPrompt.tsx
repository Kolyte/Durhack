import { Github } from 'lucide-react';
import { accountStore, signIn } from '../state/account';
import { useStoreSelector } from '../state/store';

/**
 * Shown when GitHub is busy for signed-out visitors. Signing in (free) reads repos with the person's own GitHub
 * allowance instead of the one Sonyx shares between everyone who isn't signed in.
 */
export function SignInPrompt({ message }: { message: string }) {
  const available = useStoreSelector(accountStore, (s) => s.me.signInAvailable);
  return (
    <div className="signin-prompt panel" role="alert">
      <p>{message}</p>
      {available && (
        <button className="btn btn--accent" onClick={() => signIn()}>
          <Github size={16} /> Sign in with GitHub
        </button>
      )}
    </div>
  );
}
