import type { RefObject } from 'react';

/**
 * Off-screen field that humans never see. Bots that fill every input give
 * themselves away; the API rejects the submission when it is not empty.
 */
export function Honeypot({ inputRef }: { inputRef: RefObject<HTMLInputElement> }) {
  return (
    <div className="honeypot" aria-hidden="true">
      <label>
        Website
        <input
          ref={inputRef}
          name="websiteUrl"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
        />
      </label>
    </div>
  );
}
