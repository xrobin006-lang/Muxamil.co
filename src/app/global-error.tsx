'use client'

/**
 * Global error boundary — the last line of defense when the ROOT layout
 * itself fails to render. Must render its own <html>/<body> (Next.js
 * replaces the entire document). Inline styles only: no external assets are
 * guaranteed to load in this state.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
          padding: '32px 24px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          background: '#0c1017',
          color: '#f4f4f5',
          textAlign: 'center',
        }}
      >
        <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 600 }}>Something went wrong</h1>
        <p style={{ margin: 0, maxWidth: '420px', color: '#a1a1aa' }}>
          An unexpected error occurred while loading Muxamil.co.
          {error?.digest ? ` Reference: ${error.digest}.` : ''}
        </p>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={reset}
            style={{
              height: '44px',
              padding: '0 24px',
              borderRadius: '8px',
              border: 'none',
              background: '#047857',
              color: '#ffffff',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
          <a
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              height: '44px',
              padding: '0 24px',
              borderRadius: '8px',
              border: '1px solid #3f3f46',
              color: '#f4f4f5',
              fontSize: '14px',
              fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            Back to Muxamil.co
          </a>
        </div>
      </body>
    </html>
  )
}
