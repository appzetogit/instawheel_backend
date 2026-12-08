import React from 'react';

// Returns what to send as `bookingFor` (null = booking for self) or an error to show.
export const readBookingFor = ({ on, name, phone }) => {
  if (!on) return { bookingFor: null };
  const digits = String(phone).replace(/\D/g, '');
  if (!name.trim()) return { error: 'Enter the name of the person travelling.' };
  if (!/^[6-9]\d{9}$/.test(digits)) return { error: 'Enter a valid 10 digit mobile number for the person travelling.' };
  return { bookingFor: { name: name.trim(), phone: digits } };
};

export const SELF = { on: false, name: '', phone: '' };

const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[14px] text-slate-900 outline-none focus:border-slate-900';

const BookForOther = ({ value, onChange, error }) => (
  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
    <label className="flex items-center gap-2 text-[14px] font-medium text-slate-900">
      <input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} />
      Book for someone else
    </label>
    {value.on ? (
      <div className="mt-3 space-y-2">
        <input className={inputClass} aria-label="Traveller name" placeholder="Their name" maxLength={60} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        <input className={inputClass} aria-label="Traveller mobile number" placeholder="Their mobile number" inputMode="numeric" maxLength={10} value={value.phone} onChange={(e) => onChange({ ...value, phone: e.target.value.replace(/\D/g, '') })} />
        <p className="text-[12px] text-slate-500">The driver will call them. Share the ride PIN with them; you pay for the ride.</p>
      </div>
    ) : null}
    {error ? <p className="mt-2 text-[12px] font-medium text-rose-600">{error}</p> : null}
  </div>
);

export default BookForOther;
