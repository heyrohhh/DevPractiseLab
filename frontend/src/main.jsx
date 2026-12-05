import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

function App() {
  const [items, setItems] = useState([]);
  const [health, setHealth] = useState(null);
  const [customerName, setCustomerName] = useState('Lab User');
  const [itemId, setItemId] = useState('1');
  const [quantity, setQuantity] = useState(1);
  const [orderId, setOrderId] = useState('');
  const [order, setOrder] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadItems() {
    try {
      const response = await fetch(`${API}/api/items`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load items');
      setItems(data.items);
      setNotice(`Catalog loaded from ${data.source}`);
    } catch (error) { setNotice(error.message); }
  }
  async function loadHealth() {
    try {
      const response = await fetch(`${API}/health`);
      setHealth(await response.json());
    } catch { setHealth({ status: 'unreachable', checks: { api: 'down' } }); }
  }
  async function createOrder(event) {
    event.preventDefault(); setBusy(true); setNotice('Submitting order…'); setOrder(null);
    try {
      const response = await fetch(`${API}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customerName, itemId: Number(itemId), quantity: Number(quantity) }) });
      const data = await response.json();
      if (data.order) { setOrder(data.order); setOrderId(String(data.order.id)); }
      if (!response.ok) throw new Error(`${data.error}${data.orderId ? ` (order #${data.orderId} remains ${data.status})` : ''}`);
      setNotice(`Order #${data.order.id} accepted. Worker will process it.`);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  async function lookupOrder(event) {
    event.preventDefault(); if (!orderId) return;
    try {
      const response = await fetch(`${API}/api/orders/${encodeURIComponent(orderId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setOrder(data.order); setNotice(`Order #${orderId} status: ${data.order.status}`);
    } catch (error) { setNotice(error.message); }
  }
  useEffect(() => { loadItems(); loadHealth(); const timer = setInterval(loadHealth, 5000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!order?.id) return;
    const timer = setInterval(async () => {
      try { const r = await fetch(`${API}/api/orders/${order.id}`); if (r.ok) { const d = await r.json(); setOrder(d.order); } } catch { /* health panel reports outages */ }
    }, 2000);
    return () => clearInterval(timer);
  }, [order?.id]);

  return <main className="shell">
    <header><div><p className="eyebrow">DISTRIBUTED SYSTEMS PRACTICE</p><h1>OpsLab <span>Orders</span></h1><p className="sub">A small order workflow backed by PostgreSQL, Redis and RabbitMQ.</p></div><button className="secondary" onClick={() => { loadHealth(); loadItems(); }}>Refresh checks</button></header>
    <section className="health panel"><div className="section-title"><h2>Service health</h2><span className={`pill ${health?.status === 'healthy' ? 'ok' : 'bad'}`}>{health?.status || 'checking'}</span></div><div className="checks">{['api','postgres','redis','rabbitmq'].map(name => <div className="check" key={name}><span className={`dot ${name === 'api' ? (health ? 'up' : '') : health?.checks?.[name] === 'up' ? 'up' : 'down'}`}/><span>{name}</span><b>{name === 'api' ? (health ? 'reachable' : 'checking') : health?.checks?.[name] || 'checking'}</b></div>)}</div></section>
    <div className="columns"><section className="panel"><h2>Product catalog</h2><p className="muted">Items are read through the API cache path.</p><div className="items">{items.map(item => <div className="item" key={item.id}><div><b>{item.name}</b><small>Stock: {item.stock}</small></div><strong>₹{Number(item.price).toLocaleString('en-IN')}</strong></div>)}</div><button className="secondary full" onClick={loadItems}>Reload catalog</button></section>
    <section className="panel"><h2>Create order</h2><form onSubmit={createOrder}><label>Customer name<input required value={customerName} onChange={e => setCustomerName(e.target.value)} /></label><label>Product<select value={itemId} onChange={e => setItemId(e.target.value)}>{items.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Quantity<input type="number" min="1" max="20" value={quantity} onChange={e => setQuantity(e.target.value)} /></label><button disabled={busy || !items.length}>{busy ? 'Submitting…' : 'Place order'}</button></form></section></div>
    <section className="panel order-panel"><div className="section-title"><h2>Order status</h2>{order && <span className={`pill ${order.status === 'COMPLETED' ? 'ok' : 'pending'}`}>{order.status}</span>}</div><form className="lookup" onSubmit={lookupOrder}><label>Order ID<input value={orderId} onChange={e => setOrderId(e.target.value)} placeholder="Enter order ID" /></label><button className="secondary">Look up</button></form>{order && <div className="order-result"><b>Order #{order.id}</b><span>{order.customer_name} · {order.quantity} item(s) · ₹{Number(order.total).toLocaleString('en-IN')}</span><small>Created: {new Date(order.created_at).toLocaleString()}</small></div>}{notice && <p className="notice" role="status">{notice}</p>}</section>
    <footer>Lab only · No authentication · Do not expose internal service ports publicly</footer>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
