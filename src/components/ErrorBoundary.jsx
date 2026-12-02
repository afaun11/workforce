// Penangkap error render: satu layar error tidak membuat seluruh aplikasi putih.
import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[ui] Error render:', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    // Pindah layar = coba render ulang
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-3" role="alert">
        <p className="text-sm font-extrabold text-rose-700">Terjadi kendala saat menampilkan halaman ini.</p>
        <p className="text-xs text-slate-500">Silakan muat ulang halaman. Bila masih terjadi, laporkan ke Admin Gudang.</p>
        <button type="button" onClick={() => window.location.reload()} className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition">
          Muat Ulang
        </button>
      </div>
    );
  }
}
