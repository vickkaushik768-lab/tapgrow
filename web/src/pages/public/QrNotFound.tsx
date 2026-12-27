import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui';

export default function QrNotFound() {
  return (
    <div className="container-page flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
      <p className="eyebrow">QR not recognised</p>
      <h1 className="display-2 mt-4">This card is not active.</h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">
        The code may belong to a business that is no longer on TapGrow, or the link may have been mistyped. Ask the business for their current TapGrow card.
      </p>
      <Link to="/" className="mt-8"><Button variant="secondary">Go to TapGrow</Button></Link>
    </div>
  );
}
