import React, { useEffect, useState } from 'react';
import { IndianRupee, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../../shared/api/axiosInstance';

const isOn = (value) => ['1', 'true', 'yes', 'on'].includes(String(value ?? '0').trim().toLowerCase());
const rupees = (value) => `₹${(Math.round((Number(value) || 0) * 100) / 100).toLocaleString('en-IN')}`;

/** The online fee a user pays to publish a ride, and what it has collected from the routes shown. */
const OfferFeePanel = ({ routes }) => {
  const [fee, setFee] = useState({ enabled: false, amount: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/admin/general-settings/wallet')
      .then((res) => {
        const settings = res.data?.settings || res.settings || {};
        setFee({ enabled: isOn(settings.pooling_user_offer_charge_enabled), amount: settings.pooling_user_offer_charge_amount ?? '0' });
      })
      .catch(() => toast.error('Failed to load the offer fee setting'));
  }, []);

  const save = async () => {
    const amount = Number(fee.amount);
    if (fee.enabled && !(amount > 0)) {
      toast.error('Enter an amount above 0, or switch the fee off');
      return;
    }
    try {
      setSaving(true);
      await api.patch('/admin/general-settings/wallet', {
        settings: { pooling_user_offer_charge_enabled: fee.enabled ? '1' : '0', pooling_user_offer_charge_amount: String(Math.max(0, amount || 0)) },
      });
      toast.success('Offer fee saved');
    } catch {
      toast.error('Failed to save the offer fee');
    } finally {
      setSaving(false);
    }
  };

  const paid = routes.filter((route) => route.offerCharge?.status === 'paid');
  const sum = (items) => items.reduce((total, route) => total + Number(route.offerCharge.amount || 0), 0);
  const today = new Date().toDateString();

  return (
    <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm font-black text-slate-900">User Offer Fee</p>
          <p className="text-[11px] font-medium text-slate-500">When on, a user must pay this amount online to publish a ride. Drivers and riders pay nothing.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFee((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`relative flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${fee.enabled ? 'bg-yellow-400' : 'bg-slate-300'}`}
            aria-pressed={fee.enabled}
            aria-label="User offer fee"
          >
            <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${fee.enabled ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-2">
            <IndianRupee size={12} className="text-slate-400" />
            <input
              type="number"
              min="0"
              value={fee.amount}
              onChange={(e) => setFee((prev) => ({ ...prev, amount: e.target.value }))}
              placeholder="Fee per ride"
              className="w-32 bg-transparent px-1.5 py-1.5 text-xs font-bold text-slate-900 outline-none"
            />
          </div>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-yellow-400 px-3 py-1.5 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-yellow-500 disabled:opacity-70"
          >
            <Save size={13} /> {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          ['Total collected', rupees(sum(paid))],
          ['Today', rupees(sum(paid.filter((route) => new Date(route.offerCharge.paidAt).toDateString() === today)))],
          ['Paid offers', paid.length],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
            <p className="text-base font-black text-slate-900">{value}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export default OfferFeePanel;
