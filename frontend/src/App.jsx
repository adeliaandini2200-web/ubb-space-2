import { useCallback, useEffect, useMemo, useState } from 'react';
import { divIcon } from 'leaflet';
import { MapContainer, Marker, Polygon, Popup, TileLayer } from 'react-leaflet';
import {
  ArrowDown, ArrowLeft, ArrowRight, Bell, Building2, CalendarDays, Check,
  CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Clock3,
  Download, FileCheck2, FileText, GraduationCap, LayoutDashboard, LogOut,
  Mail, MapPin, Menu, MessageCircle, Plus, Search, ShieldCheck, UserPlus, Users, X,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const API_BASE_URL = API_URL.replace(/\/api\/?$/, '');
const ADMIN_WHATSAPP_NUMBER = (import.meta.env.VITE_ADMIN_WHATSAPP_NUMBER || '6283170187219').replace(/\D/g, '');
const letterFileUrl = (path) => `${API_BASE_URL}${path}`;
const tabs = [
  { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
  { id: 'request', label: 'Ajukan Peminjaman', icon: Plus },
  { id: 'history', label: 'Kalender & Riwayat', icon: CalendarDays },
  { id: 'template', label: 'Template Surat', icon: FileText },
];
const roleLabels = {
  mahasiswa: 'Mahasiswa',
  staf_fakultas: 'Staff Fakultas',
  admin_kampus: 'Admin Kampus',
};
const statusLabels = {
  Menunggu_Validasi: 'Menunggu Validasi',
  Disetujui: 'Disetujui',
  Ditolak: 'Ditolak',
  Sedang_Digunakan: 'Sedang Digunakan',
  Selesai: 'Selesai',
};
const formatDate = (value, options = { day: 'numeric', month: 'long', year: 'numeric' }) => {
  if (!value) return '-';
  return new Intl.DateTimeFormat('id-ID', options).format(new Date(value.replace(' ', 'T')));
};
const formatTime = (value) => value?.slice(11, 16) || '-';
const toLocalInput = (date, hours, minutes = '00') => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}T${String(hours).padStart(2, '0')}:${minutes}`;
};
const defaultRequestForm = () => {
  const start = new Date();
  start.setHours(start.getHours() + 1, 0, 0, 0);
  const end = new Date(start);
  end.setHours(end.getHours() + 1);
  return {
    event_name: '',
    start_time: toLocalInput(start, start.getHours()),
    end_time: toLocalInput(end, end.getHours()),
  };
};
const initials = (name = '') => name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

async function request(path, options = {}, token = '') {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error(`Tidak dapat menghubungi API (${API_URL}). Pastikan backend dan MySQL sudah berjalan.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || 'Permintaan gagal diproses.');
  return body;
}

function StatusBadge({ status }) {
  const styles = {
    Menunggu_Validasi: 'bg-amber-50 text-amber-700',
    Disetujui: 'bg-emerald-50 text-emerald-700',
    Ditolak: 'bg-rose-50 text-rose-700',
    Sedang_Digunakan: 'bg-blue-50 text-blue-700',
    Selesai: 'bg-slate-100 text-slate-600',
  };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${styles[status] || styles.Menunggu_Validasi}`}>
    <span className={`h-1.5 w-1.5 rounded-full ${status === 'Disetujui' ? 'bg-emerald-500' : status === 'Menunggu_Validasi' ? 'bg-amber-500' : status === 'Ditolak' ? 'bg-rose-500' : status === 'Sedang_Digunakan' ? 'bg-blue-500' : 'bg-slate-400'}`} />
    {statusLabels[status] || status}
  </span>;
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('ubb-space-token') || '');
  const [activeUser, setActiveUser] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [campusMap, setCampusMap] = useState({ zones: [], buildings: [], rooms: [] });
  const [reservations, setReservations] = useState([]);
  const [pendingReservations, setPendingReservations] = useState([]);
  const [approvedReservations, setApprovedReservations] = useState([]);
  const [pendingAccounts, setPendingAccounts] = useState([]);
  const [page, setPage] = useState('dashboard');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [loading, setLoading] = useState(true);
  const [authChecking, setAuthChecking] = useState(() => Boolean(localStorage.getItem('ubb-space-token')));
  const [error, setError] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [notice, setNotice] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [selectedLetter, setSelectedLetter] = useState(null);
  const [form, setForm] = useState(defaultRequestForm);
  const isAdmin = activeUser?.role === 'admin_kampus';

  useEffect(() => {
    let cancelled = false;
    Promise.all([request('/rooms'), request('/campus-map')])
      .then(([roomRows, mapRows]) => {
        if (!cancelled) {
          setRooms(roomRows);
          setCampusMap(mapRows);
        }
      })
      .catch((err) => { if (!cancelled) setAuthError(err.message); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!token) {
      setActiveUser(null);
      setAuthChecking(false);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setAuthChecking(true);
    request('/auth/me', {}, token)
      .then(({ user }) => {
        if (!cancelled) {
          setActiveUser(user);
          setAuthError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          localStorage.removeItem('ubb-space-token');
          setToken('');
          setActiveUser(null);
          setAuthError(err.message);
        }
      })
      .finally(() => { if (!cancelled) setAuthChecking(false); });
    return () => { cancelled = true; };
  }, [token]);

  const loadData = useCallback(async () => {
    if (!token || !activeUser) return;
    setLoading(true);
    setError('');
    try {
      const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
      const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 1);
      const [reservationRows, pendingRows, approvedRows, accountRows] = await Promise.all([
        request(`/reservations?from=${encodeURIComponent(toLocalInput(monthStart, 0))}&to=${encodeURIComponent(toLocalInput(monthEnd, 0))}`, {}, token),
        isAdmin ? request('/reservations?status=Menunggu_Validasi', {}, token) : Promise.resolve([]),
        isAdmin ? Promise.all([
          request('/reservations?status=Disetujui', {}, token),
          request('/reservations?status=Sedang_Digunakan', {}, token),
        ]).then((groups) => groups.flat()) : Promise.resolve([]),
        isAdmin ? request('/admin/accounts?status=Menunggu_Validasi', {}, token) : Promise.resolve([]),
      ]);
      setReservations(reservationRows);
      setPendingReservations(pendingRows);
      setApprovedReservations(approvedRows);
      setPendingAccounts(accountRows);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [month, token, activeUser, isAdmin]);

  useEffect(() => { if (activeUser) loadData(); }, [activeUser, loadData]);

  const upcoming = useMemo(() => reservations
    .filter((reservation) => ['Disetujui', 'Sedang_Digunakan'].includes(reservation.approval_status)
      && reservation.end_time >= new Date().toISOString().slice(0, 19).replace('T', ' '))
    .sort((a, b) => a.start_time.localeCompare(b.start_time))[0], [reservations]);
  const counts = useMemo(() => ({
    total: reservations.length,
    pending: reservations.filter((reservation) => reservation.approval_status === 'Menunggu_Validasi').length,
    approved: reservations.filter((reservation) => reservation.approval_status === 'Disetujui').length,
  }), [reservations]);

  function showMessage(message) {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4000);
  }

  async function handleLogin(credentials) {
    setAuthError('');
    setAuthNotice('');
    const result = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    localStorage.setItem('ubb-space-token', result.token);
    setToken(result.token);
    setActiveUser(result.user);
    setPage('dashboard');
  }

  async function handleRegister(details) {
    setAuthError('');
    const result = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(details),
    });
    setAuthNotice(result.message);
  }

  function handleLogout() {
    localStorage.removeItem('ubb-space-token');
    setToken('');
    setActiveUser(null);
    setPage('dashboard');
    setReservations([]);
    setPendingReservations([]);
    setApprovedReservations([]);
    setPendingAccounts([]);
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError('');
    if (!form.letter_file) {
      setError('Surat peminjaman yang telah diisi dan ditandatangani wajib dilampirkan.');
      return;
    }
    if (form.letter_file.size > 10 * 1024 * 1024) {
      setError('Ukuran lampiran maksimal 10 MB.');
      return;
    }
    try {
      const body = new FormData();
      body.append('letter_file', form.letter_file);
      body.append('room_id', String(Number(form.room_id)));
      body.append('event_name', form.event_name);
      body.append('start_time', form.start_time);
      body.append('end_time', form.end_time);
      await request('/reservations', {
        method: 'POST',
        body,
      }, token);
      setForm(defaultRequestForm());
      setPage('history');
      await loadData();
      showMessage('Pengajuan berhasil dikirim dan menunggu validasi admin.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function decideReservation(reservation, decision) {
    let rejectionReason = '';
    if (decision === 'Ditolak') {
      rejectionReason = window.prompt('Tuliskan alasan penolakan:') || '';
      if (!rejectionReason.trim()) return;
    }
    setError('');
    try {
      await request(`/reservations/${reservation.reservation_id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ status: decision, rejection_reason: rejectionReason }),
      }, token);
      await loadData();
      showMessage(decision === 'Disetujui'
        ? 'Peminjaman disetujui.'
        : decision === 'Sedang_Digunakan' ? 'Ruangan ditandai sedang digunakan.'
          : decision === 'Selesai' ? 'Peminjaman ditandai selesai.' : 'Pengajuan berhasil ditolak.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function decideAccount(account) {
    setError('');
    try {
      await request(`/admin/accounts/${account.user_id}/decision`, {
        method: 'POST',
      }, token);
      await loadData();
      showMessage('Pendaftaran akun disetujui.');
    } catch (err) {
      setError(err.message);
    }
  }

  const changeMonth = (amount) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  const navigate = (nextPage) => { setPage(nextPage); setMobileMenu(false); };
  const requestRoom = (roomId) => {
    if (!roomId || isAdmin) return;
    setForm((current) => ({ ...current, room_id: String(roomId) }));
    navigate('request');
  };
  const visibleTabs = isAdmin ? tabs.filter((tab) => tab.id !== 'request') : tabs;

  if (authChecking) return <LoadingState />;
  if (!activeUser) {
    return <AuthPage
      rooms={rooms}
      error={authError}
      notice={authNotice}
      onDismissError={() => setAuthError('')}
      onLogin={handleLogin}
      onRegister={handleRegister}
    />;
  }

  return (
    <div className="min-h-screen bg-[#f5f7fb]">
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-[258px] flex-col overflow-y-auto bg-navy-950 text-white transition-transform lg:translate-x-0 ${mobileMenu ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-[84px] items-center gap-3 border-b border-white/10 px-7">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-navy-950"><Building2 size={21} /></div>
          <div><p className="text-[17px] font-bold tracking-tight">UBB <span className="text-accent">Space</span></p><p className="mt-0.5 text-[10px] uppercase tracking-[.2em] text-blue-200/70">Ruang untuk berkarya</p></div>
          <button onClick={() => setMobileMenu(false)} className="ml-auto lg:hidden" aria-label="Tutup menu"><X size={20} /></button>
        </div>
        <div className="px-4 pt-8">
          <p className="px-3 pb-3 text-[10px] font-bold uppercase tracking-[.18em] text-blue-200/50">Menu utama</p>
          <nav className="space-y-1">
            {visibleTabs.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => navigate(id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] transition ${page === id ? 'bg-white/10 font-semibold text-white' : 'text-blue-100/65 hover:bg-white/5 hover:text-white'}`}>
                <Icon size={18} className={page === id ? 'text-accent' : ''} />{label}
                {id === 'history' && counts.pending > 0 && !isAdmin && <span className="ml-auto rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-navy-950">{counts.pending}</span>}
              </button>
            ))}
            {isAdmin && <button onClick={() => navigate('admin')} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] transition ${page === 'admin' ? 'bg-white/10 font-semibold text-white' : 'text-blue-100/65 hover:bg-white/5 hover:text-white'}`}>
              <ShieldCheck size={18} className={page === 'admin' ? 'text-accent' : ''} />Validasi Pengajuan
              {pendingReservations.length > 0 && <span className="ml-auto rounded-full bg-rose-400 px-2 py-0.5 text-[10px] font-bold text-white">{pendingReservations.length}</span>}
            </button>}
            {isAdmin && <button onClick={() => navigate('accounts')} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] transition ${page === 'accounts' ? 'bg-white/10 font-semibold text-white' : 'text-blue-100/65 hover:bg-white/5 hover:text-white'}`}>
              <UserPlus size={18} className={page === 'accounts' ? 'text-accent' : ''} />Validasi Akun
              {pendingAccounts.length > 0 && <span className="ml-auto rounded-full bg-rose-400 px-2 py-0.5 text-[10px] font-bold text-white">{pendingAccounts.length}</span>}
            </button>}
          </nav>
        </div>
        <div className="mt-auto px-4 pb-5">
          <div className="rounded-2xl border border-white/10 bg-white/[.04] p-4">
            <div className="mb-3 flex items-center gap-2 text-accent"><ShieldCheck size={16} /><span className="text-[11px] font-semibold">Layanan peminjaman</span></div>
            <p className="text-xs leading-5 text-blue-100/55">Ajukan ruangan kegiatan kampus dengan mudah dan pantau proses persetujuannya.</p>
          </div>
          <p className="px-2 pt-4 text-[10px] text-blue-100/35">Universitas Bangka Belitung · 2026</p>
        </div>
      </aside>
      {mobileMenu && <button aria-label="Tutup menu" onClick={() => setMobileMenu(false)} className="fixed inset-0 z-20 bg-slate-950/30 lg:hidden" />}

      <div className="lg:pl-[258px]">
        <header className="sticky top-0 z-10 flex h-[76px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-5 backdrop-blur md:px-9">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileMenu(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Buka menu"><Menu size={20} /></button>
            <div className="hidden text-xs text-slate-400 sm:block">Layanan Kampus <span className="mx-1.5">/</span><span className="font-semibold text-slate-700">{page === 'request' ? 'Pengajuan Ruangan' : page === 'history' ? 'Kalender & Riwayat' : page === 'admin' ? 'Validasi Pengajuan' : page === 'accounts' ? 'Validasi Akun' : page === 'template' ? 'Template Surat' : 'Dashboard'}</span></div>
            <p className="text-sm font-bold text-navy-950 sm:hidden">UBB Space</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block"><p className="text-xs font-semibold text-slate-700">{activeUser.full_name}</p><p className="mt-0.5 text-[10px] text-slate-400">{roleLabels[activeUser.role]}</p></div>
            <button className="relative rounded-xl border border-slate-200 p-2.5 text-slate-500 hover:bg-slate-50" aria-label="Notifikasi"><Bell size={17} />{isAdmin && pendingReservations.length > 0 && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-rose-500" />}</button>
            <div className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-xs font-bold text-navy-900">{initials(activeUser.full_name)}</div>
            <button onClick={handleLogout} title="Keluar" aria-label="Keluar" className="rounded-xl border border-slate-200 p-2.5 text-slate-500 hover:bg-slate-50"><LogOut size={16} /></button>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-5 py-7 md:px-9 md:py-9">
          {error && <div role="alert" className="mb-5 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><span>{error}</span><button onClick={() => setError('')} aria-label="Tutup pesan"><X size={16} /></button></div>}
          {notice && <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"><CheckCircle2 size={17} />{notice}</div>}
          {loading ? <LoadingState /> : <>
            {page === 'dashboard' && <Dashboard
              activeUser={activeUser} isAdmin={isAdmin} counts={counts} upcoming={upcoming}
              pendingReservations={pendingReservations} reservations={reservations} rooms={rooms}
              campusMap={campusMap} onNavigate={navigate} onRequestRoom={requestRoom}
              onLetter={setSelectedLetter} onDecision={decideReservation}
            />}
            {page === 'request' && <RequestPage
              activeUser={activeUser} rooms={rooms} form={form} setForm={setForm}
              onSubmit={submitRequest} onNavigate={navigate}
            />}
            {page === 'history' && <HistoryPage
              month={month} changeMonth={changeMonth} reservations={reservations}
              isAdmin={isAdmin} onLetter={setSelectedLetter} onNavigate={navigate}
            />}
            {page === 'template' && <TemplatePage />}
            {page === 'admin' && isAdmin && <AdminPage
              reservations={pendingReservations} approvedReservations={approvedReservations} onDecision={decideReservation}
              onLetter={setSelectedLetter}
            />}
            {page === 'accounts' && isAdmin && <AccountValidationPage
              accounts={pendingAccounts} onDecision={decideAccount}
            />}
          </>}
        </main>
      </div>
      {selectedLetter && <LetterModal reservation={selectedLetter} onClose={() => setSelectedLetter(null)} />}
      {ADMIN_WHATSAPP_NUMBER && (
        <a
          href={`https://wa.me/${ADMIN_WHATSAPP_NUMBER}?text=${encodeURIComponent('Halo Admin UBB Space, saya ingin bertanya mengenai peminjaman ruangan.')}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat Admin via WhatsApp"
          title="Chat Admin via WhatsApp"
          className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-emerald-900/20 transition hover:-translate-y-0.5 hover:bg-[#20bd5a] md:bottom-7 md:right-7"
        >
          <MessageCircle size={27} fill="currentColor" />
        </a>
      )}
    </div>
  );
}

function LoadingState() {
  return <div className="grid min-h-[50vh] place-items-center"><div className="text-center"><div className="mx-auto h-9 w-9 animate-spin rounded-full border-[3px] border-blue-100 border-t-navy-800" /><p className="mt-4 text-sm text-slate-500">Menghubungkan ke layanan UBB Space...</p></div></div>;
}

function AuthPage({ rooms, error, notice, onDismissError, onLogin, onRegister }) {
  const [mode, setMode] = useState('login');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [details, setDetails] = useState({ role: 'mahasiswa' });
  const set = (key, value) => setDetails((current) => ({ ...current, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      if (mode === 'login') {
        await onLogin({ email: details.email, password: details.password });
      } else {
        if (details.password !== details.password_confirmation) {
          throw new Error('Konfirmasi kata sandi tidak sama.');
        }
        await onRegister(details);
        setDetails({ role: 'mahasiswa' });
        setMode('login');
      }
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="min-h-screen bg-[#f5f7fb]">
    <header className="flex h-[76px] items-center justify-between border-b border-slate-200/80 bg-white px-5 md:px-10">
      <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-navy-950 text-accent"><Building2 size={20} /></span><div><p className="text-sm font-bold text-navy-950">UBB Space</p><p className="text-[10px] uppercase tracking-[.15em] text-slate-400">Peminjaman Ruangan Kampus</p></div></div>
      <span className="hidden text-xs font-medium text-slate-500 sm:block">Universitas Bangka Belitung</span>
    </header>
    <main className="mx-auto grid max-w-[1280px] gap-8 px-5 py-8 lg:grid-cols-[.8fr_1.2fr] lg:px-9">
      <section className="order-2 space-y-5 lg:order-1">
        <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Katalog Ruangan UBB</p><h1 className="mt-2 text-[24px] font-bold tracking-tight text-navy-950">Pilih ruang untuk kegiatanmu.</h1><p className="mt-1 text-sm text-slate-500">Informasi nama, lokasi gedung, kapasitas, dan fasilitas ruang dari database kampus.</p></div>
        <RoomCatalog rooms={rooms} />
      </section>
      <section className="order-1 lg:order-2">
        <div className="mx-auto max-w-[480px] rounded-[24px] border border-slate-200/80 bg-white p-6 shadow-soft md:p-8">
          <div className="mb-6"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-navy-900"><GraduationCap size={21} /></span><h2 className="mt-4 text-[22px] font-bold tracking-tight text-navy-950">{mode === 'login' ? 'Selamat datang kembali' : 'Daftar akun peminjam'}</h2><p className="mt-1 text-xs leading-5 text-slate-500">{mode === 'login' ? 'Masuk menggunakan email dan kata sandi akun UBB Space.' : 'Pendaftaran mahasiswa, ormawa, dan staff fakultas divalidasi admin sebelum dapat masuk.'}</p></div>
          <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1"><button type="button" onClick={() => setMode('login')} className={`rounded-lg py-2.5 text-xs font-semibold ${mode === 'login' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}`}>Masuk</button><button type="button" onClick={() => setMode('register')} className={`rounded-lg py-2.5 text-xs font-semibold ${mode === 'register' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}`}>Daftar</button></div>
          {(formError || error) && <div role="alert" className="mb-4 flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700"><span>{formError || error}</span><button type="button" onClick={() => { setFormError(''); onDismissError(); }} aria-label="Tutup pesan"><X size={15} /></button></div>}
          {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs leading-5 text-emerald-700">{notice}</div>}
          <form onSubmit={submit} className="space-y-4">
            {mode === 'register' && <>
              <Field label="Nama Lengkap" required><input required maxLength="100" autoComplete="name" value={details.nama || ''} onChange={(e) => set('nama', e.target.value)} className="input-control" placeholder="Nama sesuai identitas" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="NIM" required><input required maxLength="30" value={details.nim || ''} onChange={(e) => set('nim', e.target.value)} className="input-control" placeholder="Nomor induk mahasiswa" /></Field>
                <Field label="Peran Peminjam" required><select required value={details.role} onChange={(e) => set('role', e.target.value)} className="input-control"><option value="mahasiswa">Mahasiswa</option><option value="staf_fakultas">Staff Fakultas</option></select></Field>
              </div>
            </>}
            <Field label="Email" required><div className="relative"><Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input type="email" required maxLength="255" autoComplete="email" value={details.email || ''} onChange={(e) => set('email', e.target.value)} className="input-control pl-9" placeholder="nama@ubb.ac.id" /></div></Field>
            <Field label="Kata Sandi" required><div className="relative"><input type="password" required minLength="8" maxLength="72" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={details.password || ''} onChange={(e) => set('password', e.target.value)} className="input-control" placeholder="Minimal 8 karakter" /></div></Field>
            {mode === 'register' && <Field label="Konfirmasi Kata Sandi" required><input type="password" required minLength="8" maxLength="72" autoComplete="new-password" value={details.password_confirmation || ''} onChange={(e) => set('password_confirmation', e.target.value)} className="input-control" placeholder="Ulangi kata sandi" /></Field>}
            <button type="submit" disabled={submitting} className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3.5 text-xs font-bold text-white shadow-md shadow-navy-900/15 hover:bg-navy-800 disabled:cursor-wait disabled:opacity-60">{submitting ? 'Memproses...' : mode === 'login' ? 'Masuk ke UBB Space' : 'Kirim Pendaftaran'}<ArrowRight size={15} /></button>
          </form>
          {mode === 'register' && <p className="mt-4 text-center text-[10px] leading-4 text-slate-400">Akun baru berstatus menunggu dan baru dapat digunakan setelah disetujui Admin Kampus.</p>}
        </div>
      </section>
    </main>
  </div>;
}

function RoomCatalog({ rooms, onRequest }) {
  const [search, setSearch] = useState('');
  const filteredRooms = rooms.filter((room) => `${room.room_name} ${room.building_name} ${room.zone_name} ${room.facilities}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6">
    <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 className="text-sm font-bold text-slate-800">Ruang yang tersedia</h2><p className="mt-1 text-[11px] text-slate-400">{filteredRooms.length} dari {rooms.length} ruang</p></div><div className="relative sm:w-[230px]"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(e) => setSearch(e.target.value)} className="input-control pl-9" placeholder="Cari nama, gedung, fasilitas" /></div></div>
    <div className="grid gap-3 sm:grid-cols-2">
      {filteredRooms.map((room) => <article key={room.room_id} className="rounded-xl border border-slate-100 p-4 transition hover:border-blue-200 hover:bg-blue-50/20">
        <div className="flex items-start justify-between gap-2"><div><h3 className="text-sm font-bold text-navy-950">{room.room_name}</h3></div><span className="rounded-lg bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-800">{room.capacity} orang</span></div>
        <p className="mt-2 flex items-center gap-1.5 text-[10px] font-medium text-slate-600"><MapPin size={12} />{room.building_name}</p>
        {room.zone_name && <p className="mt-1 text-[10px] text-slate-400">{room.zone_name}</p>}
        <p className="mt-3 border-t border-slate-100 pt-2 text-[10px] leading-4 text-slate-500"><span className="font-semibold text-slate-600">Fasilitas:</span> {room.facilities || 'Informasi fasilitas belum tersedia'}</p>
      </article>)}
      {!filteredRooms.length && <div className="py-8 text-center text-xs text-slate-400 sm:col-span-2">{rooms.length ? 'Tidak ada ruangan yang cocok dengan pencarian.' : 'Katalog ruangan belum dapat dimuat. Pastikan API dan database berjalan.'}</div>}
    </div>
    {onRequest && <button onClick={onRequest} className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-blue-700 hover:text-blue-900">Ajukan peminjaman <ArrowRight size={14} /></button>}
  </section>;
}

function CampusMap({ campusMap, isAdmin, onRequestRoom }) {
  const parsePolygon = (wkt) => {
    if (typeof wkt !== 'string') return [];
    const match = wkt.match(/\(\(([^)]+)\)\)/);
    if (!match) return [];
    return match[1].split(',').map((point) => {
      const [lng, lat] = point.trim().split(/\s+/).map(Number);
      return [lat, lng];
    }).filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
  };

  const pinIcon = divIcon({
    className: 'ubb-map-pin',
    html: '<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;background:#0f2f5e;border:3px solid white;box-shadow:0 4px 10px rgba(15,23,42,.35);transform:rotate(-45deg);"><div style="width:8px;height:8px;border-radius:50%;background:#e9ba72;position:absolute;left:8px;top:8px;"></div></div>',
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28],
  });

  return <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6">
    <div className="mb-5 flex items-center justify-between">
      <div>
        <h2 className="text-[15px] font-bold text-slate-800">Peta Kampus Interaktif</h2>
        <p className="mt-1 text-xs text-slate-400">Pilih gedung untuk melihat ruangan yang dapat dipinjam.</p>
      </div>
      <MapPin size={18} className="text-blue-700" />
    </div>
    <div className="h-[420px] overflow-hidden rounded-xl border border-slate-200">
      <MapContainer
        center={[-2.0750, 106.0850]}
        zoom={13}
        scrollWheelZoom
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {campusMap.zones.map((zone, index) => {
          const positions = parsePolygon(zone.polygon_wkt);
          if (!positions.length) return null;
          return <Polygon
            key={zone.zone_id}
            positions={positions}
            pathOptions={{
              color: index % 2 === 0 ? '#2563eb' : '#8b5cf6',
              fillColor: index % 2 === 0 ? '#93c5fd' : '#c4b5fd',
              fillOpacity: 0.22,
              weight: 2,
            }}
          >
            <Popup>
              <strong>{zone.zone_name}</strong>
              {zone.keterangan && <p className="mt-1 text-xs">{zone.keterangan}</p>}
            </Popup>
          </Polygon>;
        })}
        {campusMap.buildings.map((building) => {
          const lat = Number(building.latitude);
          const lng = Number(building.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const buildingRooms = campusMap.rooms.filter((room) => Number(room.building_id) === Number(building.building_id));
          return <Marker key={building.building_id} position={[lat, lng]} icon={pinIcon}>
            <Popup maxWidth={280}>
              <div className="min-w-[220px]">
                <h3 className="font-bold text-slate-800">{building.building_name}</h3>
                <p className="mt-1 text-xs text-slate-500">{building.zone_name}</p>
                {building.deskripsi && <p className="mt-2 text-xs leading-5 text-slate-600">{building.deskripsi}</p>}
                <p className="mt-3 text-xs font-bold text-slate-700">Ruangan tersedia</p>
                <div className="mt-2 space-y-2">
                  {buildingRooms.map((room) => <div key={room.room_id} className="rounded-lg border border-slate-200 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">{room.room_name}</span>
                      <span className="text-[10px] text-slate-400">{room.capacity} orang</span>
                    </div>
                    {!isAdmin && <button
                      type="button"
                      onClick={() => onRequestRoom(room.room_id)}
                      className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-navy-900 px-2 py-2 text-[10px] font-bold text-white hover:bg-navy-800"
                    >
                      <Plus size={12} /> Pinjam Ruangan
                    </button>}
                  </div>)}
                  {!buildingRooms.length && <p className="text-xs text-slate-400">Belum ada ruangan tersedia.</p>}
                </div>
              </div>
            </Popup>
          </Marker>;
        })}
      </MapContainer>
    </div>
  </section>;
}

function Dashboard({ activeUser, isAdmin, counts, upcoming, pendingReservations, reservations, rooms, campusMap, onNavigate, onRequestRoom, onLetter, onDecision }) {
  return <div className="space-y-7">
    <section className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-navy-950 via-[#12356a] to-[#28528a] px-6 py-7 text-white shadow-soft md:px-9 md:py-9">
      <div className="pointer-events-none absolute -right-10 -top-20 h-72 w-72 rounded-full border-[45px] border-white/[.045]" /><div className="pointer-events-none absolute right-32 top-28 h-36 w-36 rounded-full border border-white/10" />
      <div className="relative max-w-[700px]">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.08] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.14em] text-blue-100"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />Portal Peminjaman Ruangan</div>
        <p className="text-sm text-blue-100/80">Halo, {activeUser?.full_name?.split(' ')[0] || 'Sobat UBB'} 👋</p>
        <h1 className="mt-1 text-[27px] font-bold leading-tight tracking-tight md:text-[34px]">Ruang untuk ide besar.</h1>
        <p className="mt-3 max-w-[500px] text-sm leading-6 text-blue-100/75">Temukan ruang yang tepat untuk kegiatan kampusmu. Ajukan, pantau, dan dapatkan persetujuan dalam satu tempat.</p>
        {!isAdmin && <button onClick={() => onNavigate('request')} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-3 text-xs font-bold text-navy-950 shadow-lg shadow-black/10 transition hover:bg-[#f1bf6d]"><Plus size={16} />Ajukan Peminjaman <ArrowRight size={15} /></button>}
        {isAdmin && <button onClick={() => onNavigate('admin')} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-3 text-xs font-bold text-navy-950 shadow-lg shadow-black/10 transition hover:bg-[#f1bf6d]"><ShieldCheck size={16} />Validasi Pengajuan <ArrowRight size={15} /></button>}
      </div>
      <div className="absolute bottom-0 right-[4%] hidden h-[170px] w-[275px] items-end justify-center opacity-30 lg:flex">
        <Building2 size={150} strokeWidth={0.65} />
      </div>
    </section>

    {isAdmin ? <AdminQueuePreview reservations={pendingReservations.slice(0, 4)} onNavigate={onNavigate} onDecision={onDecision} /> : <>
      <section className="grid gap-4 sm:grid-cols-3">
        <Metric icon={ClipboardList} label="Total Pengajuan" value={counts.total} hint="Seluruh pengajuan Anda" tint="blue" />
        <Metric icon={Clock3} label="Menunggu Validasi" value={counts.pending} hint="Sedang ditinjau admin" tint="amber" />
        <Metric icon={CheckCircle2} label="Telah Disetujui" value={counts.approved} hint="Siap digunakan sesuai jadwal" tint="green" />
      </section>
      <section className="grid gap-6 xl:grid-cols-[1.4fr_.8fr]">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6">
          <div className="flex items-center justify-between"><div><h2 className="text-[15px] font-bold text-slate-800">Peminjaman Terbaru</h2><p className="mt-1 text-xs text-slate-400">Status pengajuan dan kegiatan Anda</p></div><button onClick={() => onNavigate('history')} className="text-xs font-semibold text-blue-700 hover:text-blue-900">Lihat riwayat <ArrowRight size={13} className="ml-1 inline" /></button></div>
          <div className="mt-5 space-y-3">
            {reservations.slice(0, 4).map((reservation) => <ReservationRow key={reservation.reservation_id} reservation={reservation} onLetter={onLetter} />)}
            {!reservations.length && <EmptyState title="Belum ada pengajuan" text="Mulai dengan mengajukan ruangan untuk kegiatanmu." action="Ajukan ruangan" onClick={() => onNavigate('request')} />}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6">
          <div className="flex items-center justify-between"><div><h2 className="text-[15px] font-bold text-slate-800">Jadwal Mendatang</h2><p className="mt-1 text-xs text-slate-400">Peminjaman yang telah disetujui</p></div><CalendarDays size={18} className="text-blue-700" /></div>
          {upcoming ? <div className="mt-5 rounded-2xl bg-[#f2f6fc] p-4"><div className="mb-4 flex items-center justify-between"><span className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800">{formatDate(upcoming.start_time, { day: 'numeric', month: 'short' })}</span><StatusBadge status={upcoming.approval_status} /></div><h3 className="text-sm font-bold text-navy-950">{upcoming.event_name}</h3><div className="mt-3 space-y-2 text-xs text-slate-500"><p className="flex items-center gap-2"><MapPin size={14} />{upcoming.room_name}, {upcoming.building_name}</p><p className="flex items-center gap-2"><Clock3 size={14} />{formatTime(upcoming.start_time)}–{formatTime(upcoming.end_time)} WIB</p></div>{upcoming.approval_letter_no && <button onClick={() => onLetter(upcoming)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2.5 text-xs font-semibold text-blue-800 hover:bg-blue-50"><FileCheck2 size={15} />Lihat Surat Persetujuan</button>}</div> : <div className="mt-5"><EmptyState title="Belum ada jadwal" text="Jadwal yang sudah disetujui akan tampil di sini." action="Ajukan ruangan" onClick={() => onNavigate('request')} /></div>}
          <div className="mt-5 rounded-xl border border-dashed border-slate-200 px-4 py-3"><div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600"><ShieldCheck size={15} className="text-emerald-600" />Ruang kegiatan terdata resmi</div><p className="ml-6 mt-1 text-[10px] leading-4 text-slate-400">Seluruh peminjaman mengikuti proses validasi admin kampus.</p></div>
        </div>
      </section>
    </>}
    <CampusMap campusMap={campusMap} isAdmin={isAdmin} onRequestRoom={onRequestRoom} />
    <RoomCatalog rooms={rooms} onRequest={!isAdmin ? () => onNavigate('request') : undefined} />
  </div>;
}

function Metric({ icon: Icon, label, value, hint, tint }) {
  const colors = { blue: 'bg-blue-50 text-blue-700', amber: 'bg-amber-50 text-amber-700', green: 'bg-emerald-50 text-emerald-700' };
  return <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">{label}</span><span className={`grid h-9 w-9 place-items-center rounded-xl ${colors[tint]}`}><Icon size={17} /></span></div><div className="mt-3 flex items-end justify-between"><p className="text-[30px] font-bold leading-none text-slate-800">{value}</p><span className="text-[10px] text-slate-400">{hint}</span></div></div>;
}

function ReservationRow({ reservation, onLetter }) {
  return <div className="flex flex-col gap-3 rounded-xl border border-slate-100 px-4 py-3.5 sm:flex-row sm:items-center">
    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800"><CalendarDays size={18} /></div>
    <div className="min-w-0 flex-1"><h3 className="truncate text-xs font-bold text-slate-700">{reservation.event_name}</h3><p className="mt-1 truncate text-[10px] text-slate-400">{formatDate(reservation.start_time, { day: 'numeric', month: 'short', year: 'numeric' })} · {reservation.room_name}</p></div>
    <div className="flex flex-wrap items-center gap-2"><ReservationLetterLink reservation={reservation} /><StatusBadge status={reservation.approval_status} />{reservation.approval_letter_no && <button onClick={() => onLetter(reservation)} title="Lihat surat persetujuan" className="rounded-lg p-2 text-blue-700 hover:bg-blue-50"><FileText size={16} /></button>}</div>
  </div>;
}

function ReservationLetterLink({ reservation }) {
  if (!reservation.letter_file_path) {
    return <span className="text-[10px] text-slate-400">Surat lampiran tidak tersedia</span>;
  }
  return <a href={letterFileUrl(reservation.letter_file_path)} target="_blank" rel="noreferrer" download={reservation.letter_original_name || 'surat-peminjaman'} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-100 px-2.5 py-2 text-[10px] font-semibold text-blue-700 hover:bg-blue-50">
    <Download size={13} />Lihat / Unduh Surat
  </a>;
}

function RequestPage({ activeUser, rooms, form, setForm, onSubmit, onNavigate }) {
  if (activeUser?.role === 'admin_kampus') {
    return <EmptyState title="Akun admin tidak dapat meminjam ruangan" text="Silakan pilih akun mahasiswa, ormawa, atau staff fakultas untuk membuat pengajuan." action="Kembali ke ringkasan" onClick={() => onNavigate('dashboard')} />;
  }
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const selectedRoom = rooms.find((room) => String(room.room_id) === String(form.room_id));
  const now = new Date();
  const defaultStart = new Date(now.getTime() + 3600000);
  defaultStart.setMinutes(0, 0, 0);
  const defaultEnd = new Date(defaultStart.getTime() + 3600000);
  return <div className="mx-auto max-w-[920px]">
    <div className="mb-6"><button onClick={() => onNavigate('dashboard')} className="mb-3 inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-slate-700"><ArrowLeft size={14} />Kembali</button><h1 className="text-[25px] font-bold tracking-tight text-navy-950">Ajukan Peminjaman Ruangan</h1><p className="mt-1.5 text-sm text-slate-500">Lengkapi detail kegiatan untuk mengirim permohonan penggunaan ruang.</p></div>
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-7">
        <div className="mb-6 flex items-center gap-3 border-b border-slate-100 pb-4"><span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-navy-900"><ClipboardList size={17} /></span><div><h2 className="text-sm font-bold text-slate-800">Informasi Kegiatan</h2><p className="mt-0.5 text-[11px] text-slate-400">Identitas peminjam mengikuti akun yang telah divalidasi.</p></div></div>
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Nama Kegiatan" required><input required maxLength="150" value={form.event_name || ''} onChange={(e) => set('event_name', e.target.value)} placeholder="Contoh: Seminar Nasional Teknologi" className="input-control" /></Field>
          <p className="text-[11px] leading-5 text-slate-500 md:col-span-2">Kapasitas maksimal ruangan: {selectedRoom?.capacity || '-'} orang.</p>
        </div>
        {activeUser && <div className="mt-5 flex items-center gap-3 rounded-xl bg-slate-50 p-3.5"><div className="grid h-9 w-9 place-items-center rounded-full bg-navy-900 text-[10px] font-bold text-white">{initials(activeUser.full_name)}</div><div><p className="text-xs font-semibold text-slate-700">{activeUser.full_name}</p><p className="mt-0.5 text-[10px] text-slate-400">{roleLabels[activeUser.role]} · {activeUser.nim_nip}</p></div></div>}
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-7">
        <div className="mb-6 flex items-center gap-3 border-b border-slate-100 pb-4"><span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-700"><MapPin size={17} /></span><div><h2 className="text-sm font-bold text-slate-800">Ruangan & Jadwal</h2><p className="mt-0.5 text-[11px] text-slate-400">Pastikan kapasitas dan waktu sesuai kebutuhan.</p></div></div>
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Pilih Ruangan" required><select required value={form.room_id || ''} onChange={(e) => set('room_id', e.target.value)} className="input-control"><option value="">Pilih ruangan kampus</option>{rooms.map((room) => <option key={room.room_id} value={room.room_id}>{room.room_name} · {room.building_name} · {room.capacity} orang · {room.facilities}</option>)}</select></Field>
          <Field label="Tanggal Kegiatan" required><input type="date" required min={toLocalInput(new Date(), 0).slice(0, 10)} value={form.start_time?.slice(0, 10) || ''} onChange={(e) => {
            const startHour = form.start_time?.slice(11, 16) || '09:00';
            const endHour = form.end_time?.slice(11, 16) || '11:00';
            setForm((current) => ({ ...current, start_time: `${e.target.value}T${startHour}`, end_time: `${e.target.value}T${endHour}` }));
          }} className="input-control" /></Field>
          <Field label="Waktu Mulai" required><input type="time" required value={form.start_time?.slice(11, 16) || toLocalInput(defaultStart, defaultStart.getHours()).slice(11)} onChange={(e) => set('start_time', `${form.start_time?.slice(0, 10) || toLocalInput(defaultStart, defaultStart.getHours()).slice(0, 10)}T${e.target.value}`)} className="input-control" /></Field>
          <Field label="Waktu Selesai" required><input type="time" required value={form.end_time?.slice(11, 16) || toLocalInput(defaultEnd, defaultEnd.getHours()).slice(11)} onChange={(e) => set('end_time', `${form.end_time?.slice(0, 10) || toLocalInput(defaultEnd, defaultStart.getHours()).slice(0, 10)}T${e.target.value}`)} className="input-control" /></Field>
        </div>
        {selectedRoom && <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-blue-50/70 px-4 py-3 text-[11px] text-blue-900"><span className="font-bold">{selectedRoom.room_name}</span><span className="text-blue-800/60">{selectedRoom.building_name} · {selectedRoom.zone_name}</span><span className="flex items-center gap-1"><Users size={13} />Maks. {selectedRoom.capacity} peserta</span><span className="text-blue-800/60">Fasilitas: {selectedRoom.facilities}</span></div>}
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-7">
        <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4"><span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-navy-900"><FileCheck2 size={17} /></span><div><h2 className="text-sm font-bold text-slate-800">Surat Peminjaman</h2><p className="mt-0.5 text-[11px] text-slate-400">Lampirkan surat yang sudah diisi dan ditandatangani. Berkas wajib untuk mengirim pengajuan.</p></div></div>
        <Field label="Unggah surat peminjaman" required>
          <input required type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => set('letter_file', e.target.files?.[0] || null)} className="input-control file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-800" />
        </Field>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400"><span>Format PDF, DOC, atau DOCX · maksimal 10 MB</span><a href="/templates/template-surat-permohonan-ruangan.html" download="Template-Surat-Permohonan-Ruangan-UBB.html" className="inline-flex items-center gap-1.5 font-bold text-blue-700 hover:text-blue-900"><Download size={13} />Unduh template surat</a></div>
        {form.letter_file && <p className="mt-2 truncate text-[11px] font-medium text-emerald-700">Lampiran dipilih: {form.letter_file.name}</p>}
      </div>
      <div className="flex flex-col-reverse justify-between gap-3 sm:flex-row sm:items-center"><p className="text-[11px] text-slate-400">Pengajuan akan masuk ke admin kampus untuk divalidasi.</p><div className="flex gap-3"><button type="button" onClick={() => onNavigate('dashboard')} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-50">Batal</button><button type="submit" className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-6 py-3 text-xs font-bold text-white shadow-md shadow-navy-900/15 hover:bg-navy-800"><ArrowDown size={15} className="rotate-[-45deg]" />Kirim Pengajuan</button></div></div>
    </form>
  </div>;
}

function Field({ label, required, className = '', children }) {
  return <label className={`block ${className}`}><span className="mb-2 block text-xs font-semibold text-slate-600">{label}{required && <span className="ml-1 text-rose-500">*</span>}</span>{children}</label>;
}

function HistoryPage({ month, changeMonth, reservations, isAdmin, onLetter, onNavigate }) {
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const offset = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
  const trailingOffset = (7 - ((offset + days) % 7)) % 7;
  const isCurrentMonth = month.getMonth() === new Date().getMonth() && month.getFullYear() === new Date().getFullYear();
  const byDay = useMemo(() => {
    const grouped = {};
    reservations.forEach((reservation) => {
      const date = new Date(reservation.start_time.replace(' ', 'T'));
      if (date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth()) {
        const day = date.getDate();
        if (!grouped[day]) grouped[day] = [];
        grouped[day].push(reservation);
      }
    });
    return grouped;
  }, [reservations, month]);
  const filtered = reservations;
  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><h1 className="text-[25px] font-bold tracking-tight text-navy-950">{isAdmin ? 'Kalender Peminjaman' : 'Kalender & Riwayat'}</h1><p className="mt-1.5 text-sm text-slate-500">{isAdmin ? 'Jadwal kegiatan dan status ruangan kampus.' : 'Pantau jadwal kegiatan dan status pengajuan ruangan Anda.'}</p></div>{!isAdmin && <button onClick={() => onNavigate('request')} className="inline-flex items-center justify-center gap-2 self-start rounded-xl bg-navy-900 px-4 py-3 text-xs font-bold text-white hover:bg-navy-800 sm:self-auto"><Plus size={15} />Ajukan Ruangan</button>}</div>
    <div className="grid gap-6 xl:grid-cols-[1.25fr_.75fr]">
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6">
        <div className="mb-5 flex items-center justify-between"><div><p className="text-[15px] font-bold text-slate-800">{month.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</p><p className="mt-1 text-[11px] text-slate-400">{reservations.length ? 'Kegiatan dan jadwal peminjaman ruangan' : 'Belum ada jadwal pada bulan ini. Kalender tetap dapat digunakan.'}</p></div><div className="flex gap-1"><button onClick={() => changeMonth(-1)} aria-label="Bulan sebelumnya" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><ChevronLeft size={16} /></button>{!isCurrentMonth && <button onClick={() => changeMonth(-(month.getMonth() - new Date().getMonth()) - (12 * (month.getFullYear() - new Date().getFullYear())))} className="rounded-lg border border-slate-200 px-2.5 text-[10px] font-bold text-slate-500 hover:bg-slate-50">Hari ini</button>}<button onClick={() => changeMonth(1)} aria-label="Bulan berikutnya" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><ChevronRight size={16} /></button></div></div>
        <div className="grid grid-cols-7 border-b border-slate-100 pb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">{['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((day) => <div key={day}>{day}</div>)}</div>
        <div className="mt-1 grid grid-cols-7">
          {Array.from({ length: offset }, (_, i) => <div key={`empty-${i}`} className="min-h-[82px] border-b border-r border-slate-50 sm:min-h-[106px]" />)}
          {Array.from({ length: days }, (_, i) => {
            const number = i + 1;
            const dayReservations = byDay[number] || [];
            const isToday = number === new Date().getDate() && month.getMonth() === new Date().getMonth() && month.getFullYear() === new Date().getFullYear();
            return <div key={number} className={`min-h-[82px] border-b border-r border-slate-50 p-1.5 sm:min-h-[106px] sm:p-2 ${dayReservations.some((r) => ['Disetujui', 'Sedang_Digunakan', 'Selesai'].includes(r.approval_status)) ? 'calendar-paper' : ''}`}>
              <span className={`grid h-6 w-6 place-items-center rounded-full text-[10px] ${isToday ? 'bg-navy-900 font-bold text-white' : 'font-medium text-slate-500'}`}>{number}</span>
              <div className="mt-1 space-y-1">{dayReservations.slice(0, 2).map((reservation) => <button key={reservation.reservation_id} onClick={() => reservation.approval_letter_no && onLetter(reservation)} title={`${reservation.event_name} — ${reservation.room_name}`} className={`w-full truncate rounded px-1 py-1 text-left text-[8px] font-semibold sm:text-[9px] ${['Disetujui', 'Sedang_Digunakan', 'Selesai'].includes(reservation.approval_status) ? 'bg-emerald-100 text-emerald-800' : reservation.approval_status === 'Menunggu_Validasi' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{reservation.event_name}</button>)}{dayReservations.length > 2 && <p className="px-1 text-[8px] text-slate-400">+{dayReservations.length - 2} lainnya</p>}</div>
            </div>;
          })}
          {Array.from({ length: trailingOffset }, (_, i) => <div key={`trailing-${i}`} className="min-h-[82px] border-b border-r border-slate-50 bg-slate-50/20 sm:min-h-[106px]" />)}
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-[10px] text-slate-500"><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-400" />Disetujui / Digunakan / Selesai</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-amber-400" />Menunggu Validasi</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-rose-400" />Ditolak</span></div>
      </section>
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6"><div className="flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-800">Riwayat Pengajuan</h2><p className="mt-1 text-[11px] text-slate-400">{filtered.length} kegiatan bulan ini</p></div><span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-blue-800"><ClipboardList size={17} /></span></div>
        <div className="mt-4 max-h-[570px] space-y-3 overflow-y-auto pr-1">{filtered.map((reservation) => <div key={reservation.reservation_id} className="rounded-xl border border-slate-100 p-3.5"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate text-xs font-bold text-slate-700">{reservation.event_name}</h3>{isAdmin && <p className="mt-1 text-[10px] text-blue-700">{reservation.borrower_name} · {roleLabels[reservation.borrower_role]}</p>}</div><StatusBadge status={reservation.approval_status} /></div><p className="mt-2 text-[10px] text-slate-400">{formatDate(reservation.start_time, { day: 'numeric', month: 'short' })} · {formatTime(reservation.start_time)}–{formatTime(reservation.end_time)}</p><p className="mt-1 text-[10px] text-slate-500">{reservation.room_name} · {reservation.building_name}</p><div className="mt-2 flex flex-wrap items-center gap-2"><ReservationLetterLink reservation={reservation} />{reservation.approval_letter_no && <button onClick={() => onLetter(reservation)} className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-blue-700 hover:text-blue-900"><FileText size={13} />Lihat surat persetujuan</button>}</div></div>)}
          {!filtered.length && <EmptyState title="Belum ada jadwal" text="Pengajuan Anda akan muncul di kalender dan riwayat." action={!isAdmin ? 'Ajukan ruangan' : undefined} onClick={() => onNavigate('request')} />}
        </div>
      </section>
    </div>
  </div>;
}

function AdminPage({ reservations, approvedReservations, onDecision }) {
  return <div className="space-y-6">
    <div><h1 className="text-[25px] font-bold tracking-tight text-navy-950">Validasi Pengajuan</h1><p className="mt-1.5 text-sm text-slate-500">Tinjau detail kegiatan sebelum menyetujui atau menolak peminjaman.</p></div>
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6"><div className="mb-5 flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-800">Antrean Validasi</h2><p className="mt-1 text-[11px] text-slate-400">{reservations.length} pengajuan menunggu ditinjau</p></div><span className="rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-bold text-amber-700">{reservations.length} Menunggu</span></div>
      <div className="space-y-4">{reservations.map((reservation) => <AdminRequestCard key={reservation.reservation_id} reservation={reservation} onDecision={onDecision} />)}
        {!reservations.length && <EmptyState title="Semua pengajuan sudah ditinjau" text="Pengajuan yang masuk akan ditampilkan di halaman ini." />}
      </div>
    </div>
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6"><div className="mb-5"><h2 className="text-sm font-bold text-slate-800">Peminjaman Disetujui</h2><p className="mt-1 text-[11px] text-slate-400">Tandai selesai setelah waktu kegiatan berakhir.</p></div>
      <div className="space-y-3">{approvedReservations.map((reservation) => <ApprovedReservationCard
        key={reservation.reservation_id}
        reservation={reservation}
        onStart={() => onDecision(reservation, 'Sedang_Digunakan')}
        onComplete={() => onDecision(reservation, 'Selesai')}
      />)}
        {!approvedReservations.length && <EmptyState title="Belum ada peminjaman aktif" text="Jadwal yang disetujui admin akan ditampilkan di sini." />}
      </div>
    </div>
  </div>;
}

function AccountValidationPage({ accounts, onDecision }) {
  return <div className="space-y-6">
    <div><h1 className="text-[25px] font-bold tracking-tight text-navy-950">Validasi Akun Peminjam</h1><p className="mt-1.5 text-sm text-slate-500">Periksa identitas mahasiswa dan staf fakultas sebelum mengaktifkan akses peminjaman.</p></div>
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6">
      <div className="mb-5 flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-800">Pendaftaran Menunggu Validasi</h2><p className="mt-1 text-[11px] text-slate-400">{accounts.length} akun menunggu keputusan admin</p></div><span className="rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-bold text-amber-700">{accounts.length} Menunggu</span></div>
      <div className="space-y-3">{accounts.map((account) => <article key={account.user_id} className="rounded-xl border border-slate-100 p-4 md:p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-navy-900"><UserPlus size={17} /></span><div><h3 className="text-sm font-bold text-slate-800">{account.full_name}</h3><p className="mt-1 text-[11px] text-blue-700">{roleLabels[account.role]}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500"><span>{account.email}</span><span>NIM: {account.nim_nip}</span></div><p className="mt-1 text-[10px] text-slate-400">Daftar {formatDate(account.created_at)}</p></div></div>
          <div className="flex gap-2 pl-[52px] sm:pl-0"><button onClick={() => onDecision(account)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-700"><Check size={13} />ACC / Aktifkan</button></div>
        </div>
      </article>)}
        {!accounts.length && <EmptyState title="Tidak ada pendaftaran menunggu" text="Pendaftar baru akan tampil di sini setelah mengirim formulir." />}
      </div>
    </section>
  </div>;
}

function ApprovedReservationCard({ reservation, onStart, onComplete }) {
  const ended = new Date(reservation.end_time.replace(' ', 'T')) <= new Date();
  const inUse = reservation.approval_status === 'Sedang_Digunakan';
  return <article className="flex flex-col justify-between gap-3 rounded-xl border border-slate-100 p-4 sm:flex-row sm:items-center">
    <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-xs font-bold text-slate-700">{reservation.event_name}</h3><StatusBadge status={reservation.approval_status} /></div><p className="mt-1 text-[10px] text-slate-500">{reservation.borrower_name} · {reservation.room_name}, {reservation.building_name}</p><p className="mt-1 text-[10px] text-slate-400">{formatDate(reservation.start_time, { day: 'numeric', month: 'short', year: 'numeric' })} · {formatTime(reservation.start_time)}–{formatTime(reservation.end_time)}</p></div>
    {inUse
      ? <button disabled={!ended} onClick={onComplete} className="rounded-lg bg-blue-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500">{ended ? 'Tandai Selesai' : 'Belum Berakhir'}</button>
      : <button onClick={onStart} className="rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-700">Mulai Digunakan</button>}
  </article>;
}

function AdminQueuePreview({ reservations, onNavigate, onDecision }) {
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-[15px] font-bold text-slate-800">Perlu Validasi</h2><p className="mt-1 text-xs text-slate-400">Pengajuan terbaru dari peminjam kampus</p></div><button onClick={() => onNavigate('admin')} className="text-xs font-semibold text-blue-700 hover:text-blue-900">Lihat semua <ArrowRight size={13} className="ml-1 inline" /></button></div>
    <div className="space-y-3">{reservations.map((reservation) => <AdminRequestCard key={reservation.reservation_id} reservation={reservation} onDecision={onDecision} compact />)}{!reservations.length && <EmptyState title="Tidak ada pengajuan menunggu" text="Antrean validasi Anda sedang kosong." />}</div>
  </section>;
}

function AdminRequestCard({ reservation, onDecision, compact = false }) {
  return <article className="rounded-xl border border-slate-100 p-4 md:p-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div className="flex gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700"><FileText size={18} /></div><div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-slate-800">{reservation.event_name}</h3><StatusBadge status="Menunggu_Validasi" /></div><p className="mt-1 text-[11px] text-slate-500">{reservation.borrower_name} · {roleLabels[reservation.borrower_role]} · NIM {reservation.nim_nip}</p><div className="mt-2"><ReservationLetterLink reservation={reservation} /></div></div></div>
    <div className="flex gap-2 pl-[52px] sm:pl-0"><button onClick={() => onDecision(reservation, 'Ditolak')} className="rounded-lg border border-rose-200 px-3 py-2 text-[10px] font-bold text-rose-700 hover:bg-rose-50">Tolak</button><button onClick={() => onDecision(reservation, 'Disetujui')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-700"><Check size={13} />Setujui</button></div></div>
    {!compact && <div className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2"><DetailItem icon={CalendarDays} label="Waktu" value={`${formatDate(reservation.start_time, { day: 'numeric', month: 'short', year: 'numeric' })} · ${formatTime(reservation.start_time)}–${formatTime(reservation.end_time)}`} /><DetailItem icon={MapPin} label="Lokasi" value={`${reservation.room_name} · ${reservation.building_name}`} /></div>}
  </article>;
}

function DetailItem({ icon: Icon, label, value }) {
  return <div className="flex gap-2"><Icon size={14} className="mt-0.5 shrink-0 text-slate-400" /><div><p className="text-[9px] uppercase tracking-wide text-slate-400">{label}</p><p className="mt-0.5 text-[10px] font-semibold text-slate-600">{value}</p></div></div>;
}

function EmptyState({ title, text, action, onClick }) {
  return <div className="flex min-h-[150px] flex-col items-center justify-center px-4 py-7 text-center"><div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-50 text-slate-400"><CalendarDays size={19} /></div><h3 className="mt-3 text-xs font-bold text-slate-600">{title}</h3><p className="mt-1 max-w-[260px] text-[10px] leading-4 text-slate-400">{text}</p>{action && <button onClick={onClick} className="mt-3 text-[10px] font-bold text-blue-700 hover:text-blue-900">{action} <ArrowRight size={12} className="ml-1 inline" /></button>}</div>;
}

function TemplatePage() {
  return <div className="mx-auto max-w-[920px] space-y-6">
    <div><h1 className="text-[25px] font-bold tracking-tight text-navy-950">Template Surat Permohonan</h1><p className="mt-1.5 text-sm text-slate-500">Unduh dan lengkapi surat permohonan peminjaman ruangan untuk kegiatan di lingkungan UBB.</p></div>
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft md:p-7">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-navy-900"><FileText size={20} /></span><div><h2 className="text-sm font-bold text-slate-800">Template Surat Permohonan Peminjaman Ruangan</h2><p className="mt-1 max-w-[560px] text-xs leading-5 text-slate-500">File HTML siap cetak. Buka di browser atau Word, lalu edit teks bertanda kurung langsung pada dokumen.</p></div></div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <a href="/templates/template-surat-permohonan-ruangan.html" target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-xs font-bold text-navy-900 hover:bg-slate-50"><FileText size={15} />Buka & Cetak</a>
          <a href="/templates/template-surat-permohonan-ruangan.html" download="Template-Surat-Permohonan-Ruangan-UBB.html" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3 text-xs font-bold text-white shadow-md shadow-navy-900/15 hover:bg-navy-800"><Download size={15} />Unduh HTML</a>
        </div>
      </div>
      <div className="mt-6 rounded-xl border border-slate-200 bg-[#fbfcfe] p-5 text-[11px] leading-6 text-slate-600 md:p-7">
        <div className="border-b-2 border-slate-700 pb-3 text-center font-bold"><p>KEMENTERIAN PENDIDIKAN, KEBUDAYAAN, RISET, DAN TEKNOLOGI</p><p className="text-sm text-navy-950">UNIVERSITAS BANGKA BELITUNG</p><p>FAKULTAS EKONOMI DAN BISNIS</p><p>[NAMA ORMAWA / INSTANSI PEMINJAM, misal: HIMPUNAN MAHASISWA BISNIS DIGITAL]</p><p>Sekretariat : Gedung Timah II, Lantai I Kampus Terpadu UBB Desa Balunijuk, Bangka</p><p>Contact Person: [Nama & No. HP CP] | E-mail: [Email Ormawa/Peminjam]</p></div>
        <div className="mx-auto mt-5 max-w-[620px]">
          <div className="grid grid-cols-[1fr_auto] gap-x-4"><p>Nomor : [Nomor Surat, misal: .../UN50.1/ORMAWA/FEB-UBB/XI/2026]</p><p className="text-right">Bangka, [Tanggal Surat]</p></div>
          <p>Lampiran : -</p><p>Hal : Peminjaman Ruangan</p>
          <div className="mt-5"><p>Yth.</p><p>Kepala AUK Fakultas Ekonomi dan Bisnis</p><p>Universitas Bangka Belitung</p><p>di-</p><p>tempat</p></div>
          <div className="mt-5 space-y-2"><p>Dengan hormat,</p><p>Sehubungan akan dilaksanakannya kegiatan [Nama Kegiatan], maka kami selaku pengurus [Nama Ormawa / Unit Peminjam] Fakultas Ekonomi dan Bisnis Universitas Bangka Belitung bermaksud mengajukan peminjaman ruangan untuk kegiatan tersebut. Yang akan dilaksanakan pada:</p>
            <div className="grid grid-cols-[130px_1fr]"><span>Hari/tanggal</span><span>: [Hari, Tanggal Kegiatan]</span><span>Waktu</span><span>: [Waktu Mulai] WIB s.d. selesai</span><span>Tempat</span><span>: [Nama Ruangan, misal: FEB 1]</span></div>
            <p>Demikian surat ini kami ajukan, atas perhatian dan kerja samanya kami ucapkan terima kasih.</p>
          </div>
          <div className="mt-6 ml-auto w-[250px] text-center"><p>Bangka, [Tanggal Surat]</p><p>[Jabatan Peminjam, misal: Ketua Pelaksana / Ketua Ormawa]</p><div className="h-16" /><p>[Nama Lengkap Penandatangan]</p><p>NIM/NIP. [Nomor Induk]</p></div>
        </div>
      </div>
      <p className="mt-4 text-[10px] leading-4 text-slate-400">Klik teks bertanda kurung pada file HTML untuk menggantinya. Gunakan tombol Cetak / Simpan PDF pada dokumen untuk mencetak surat.</p>
    </section>
  </div>;
}

function LetterModal({ reservation, onClose }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-navy-950/50 p-4 backdrop-blur-sm">
    <div className="relative my-auto w-full max-w-[760px]">
      <div className="no-print mb-3 flex justify-end gap-2"><button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-navy-900 shadow hover:bg-blue-50"><Download size={15} />Cetak / Simpan PDF</button><button onClick={onClose} aria-label="Tutup surat" className="rounded-xl bg-white p-2.5 text-slate-500 shadow hover:bg-slate-100"><X size={18} /></button></div>
      <div className="print-letter rounded-sm bg-white px-8 py-9 shadow-2xl md:px-14 md:py-12">
        <div className="flex items-center gap-4 border-b-[3px] border-double border-slate-800 pb-4"><div className="grid h-14 w-14 shrink-0 place-items-center rounded-full border-2 border-navy-900 text-navy-900"><Building2 size={27} /></div><div className="flex-1 text-center"><p className="text-[11px] font-bold uppercase tracking-wide">Kementerian Pendidikan Tinggi, Sains, dan Teknologi</p><p className="mt-1 text-[17px] font-extrabold uppercase tracking-wide text-navy-950">Universitas Bangka Belitung</p><p className="mt-1 text-[10px] text-slate-600">Balunijuk, Merawang, Kabupaten Bangka, Kepulauan Bangka Belitung</p></div><div className="w-14" /></div>
        <div className="mt-7 text-center"><h2 className="text-[16px] font-bold uppercase underline underline-offset-4">Surat Persetujuan Peminjaman Ruangan</h2><p className="mt-2 text-xs">Nomor: {reservation.approval_letter_no || 'UBB/SPACE/-'}</p></div>
        <div className="mt-7 space-y-4 text-[12px] leading-6 text-slate-800"><p>Dengan ini menerangkan bahwa permohonan peminjaman ruangan yang diajukan telah <strong>disetujui</strong> dengan rincian sebagai berikut:</p>
          <table className="w-full border-collapse text-[11px]"><tbody>
            {[['Nama peminjam', reservation.borrower_name], ['NIM', reservation.nim_nip], ['Kategori peminjam', roleLabels[reservation.borrower_role] || reservation.borrower_role], ['Nama kegiatan', reservation.event_name], ['Ruangan', reservation.room_name], ['Lokasi', reservation.building_name], ['Tanggal', formatDate(reservation.start_time)], ['Waktu', `${formatTime(reservation.start_time)}–${formatTime(reservation.end_time)} WIB`]].map(([label, value]) => <tr key={label} className="border-b border-slate-200"><td className="w-[165px] py-2 pr-3 font-semibold">{label}</td><td className="py-2 pr-2">:</td><td className="py-2">{value || '-'}</td></tr>)}
          </tbody></table>
          <p>Ruangan tersebut dapat digunakan pada tanggal dan waktu sebagaimana tercantum di atas. Peminjam wajib menjaga kebersihan, ketertiban, dan fasilitas ruangan serta mengembalikan ruangan sesuai ketentuan yang berlaku di lingkungan Universitas Bangka Belitung.</p>
        </div>
        <div className="mt-8 flex justify-end"><div className="w-[225px] text-center text-[11px] leading-5"><p>Balunijuk, {formatDate(reservation.approval_letter_date || reservation.reviewed_at)}</p><p>Admin Kampus UBB,</p><div className="h-[68px]" /><p className="font-bold underline">{reservation.reviewer_name || 'Admin Kampus'}</p><p>NIP. .....................................</p></div></div>
        <div className="mt-7 border-t border-slate-200 pt-2 text-[9px] text-slate-400">Dokumen ini diterbitkan melalui UBB Space setelah permohonan disetujui oleh admin kampus.</div>
      </div>
    </div>
  </div>;
}

export default App;
