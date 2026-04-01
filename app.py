import os, json, time
from datetime import datetime
from flask import Flask, render_template, request, jsonify
from dotenv import load_dotenv
from google import genai

load_dotenv()
_gemini_client = genai.Client(api_key=os.getenv("GEMINI_API_KEY", ""))

app = Flask(__name__)

# Use /tmp on cloud (Render), local dir otherwise
DATA_DIR = '/tmp' if os.environ.get('RENDER') else '.'
DATA_FILE      = os.path.join(DATA_DIR, 'data.json')
LOG_FILE       = os.path.join(DATA_DIR, 'log.json')
SALES_FILE     = os.path.join(DATA_DIR, 'sales.json')
PURCHASES_FILE = os.path.join(DATA_DIR, 'purchases.json')

# ── file helpers ──────────────────────────────────────────────────────────────

def rj(path, default):
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)

def wj(path, data):
    with open(path, 'w') as f:
        json.dump(data, f, indent=2)

def now_iso():
    return datetime.now().isoformat(timespec='seconds')

def today():
    return datetime.now().strftime('%Y-%m-%d')

def push_log(action, detail, item='', amount=0.0):
    logs = rj(LOG_FILE, [])
    logs.append({
        'id':        str(int(time.time() * 1000)),
        'timestamp': now_iso(),
        'date':      today(),
        'action':    action,
        'item':      item,
        'detail':    detail,
        'amount':    round(amount, 2)
    })
    wj(LOG_FILE, logs)

# ── pages ─────────────────────────────────────────────────────────────────────

@app.route('/')
def index():
    return render_template('index.html')

# ── items CRUD ────────────────────────────────────────────────────────────────

@app.route('/api/items', methods=['GET'])
def get_items():
    return jsonify(rj(DATA_FILE, []))

@app.route('/api/items', methods=['POST'])
def add_item():
    item  = request.get_json()
    items = rj(DATA_FILE, [])
    if any(i['name'].lower() == item['name'].lower() for i in items):
        return jsonify({'error': 'Item already exists'}), 400
    item['id'] = str(int(time.time() * 1000))
    items.append(item)
    wj(DATA_FILE, items)
    push_log('ADD', f"Added {item['name']} — {item['currentStock']} units @ ₹{item.get('unitPrice',0)}", item['name'])
    return jsonify(item), 201

@app.route('/api/items/<iid>', methods=['PUT'])
def update_item(iid):
    data  = request.get_json()
    items = rj(DATA_FILE, [])
    for idx, item in enumerate(items):
        if item['id'] == iid:
            old = item.get('currentStock', 0)
            items[idx] = {**item, **data}
            wj(DATA_FILE, items)
            push_log('UPDATE', f"Updated {items[idx]['name']} stock {old}→{items[idx]['currentStock']}", items[idx]['name'])
            return jsonify(items[idx])
    return jsonify({'error': 'Not found'}), 404

@app.route('/api/items/<iid>', methods=['DELETE'])
def delete_item(iid):
    items  = rj(DATA_FILE, [])
    target = next((i for i in items if i['id'] == iid), None)
    wj(DATA_FILE, [i for i in items if i['id'] != iid])
    if target:
        push_log('DELETE', f"Removed {target['name']} from inventory", target['name'])
    return jsonify({'success': True})

# ── sales ─────────────────────────────────────────────────────────────────────

@app.route('/api/sales', methods=['GET'])
def get_sales():
    date  = request.args.get('date')
    sales = rj(SALES_FILE, [])
    if date:
        sales = [s for s in sales if s['date'] == date]
    return jsonify(sales)

@app.route('/api/sales', methods=['POST'])
def record_sale():
    data  = request.get_json()
    items = rj(DATA_FILE, [])
    for idx, item in enumerate(items):
        if item['id'] == data['item_id']:
            qty   = float(data['qty'])
            price = float(data.get('unit_price', item.get('unitPrice', 0)))
            total = round(qty * price, 2)
            items[idx]['currentStock'] = max(0, item['currentStock'] - qty)
            wj(DATA_FILE, items)
            sales = rj(SALES_FILE, [])
            sales.append({
                'id':         str(int(time.time() * 1000)),
                'timestamp':  now_iso(),
                'date':       today(),
                'item_id':    data['item_id'],
                'item_name':  item['name'],
                'category':   item.get('category', ''),
                'qty':        qty,
                'unit_price': price,
                'total':      total
            })
            wj(SALES_FILE, sales)
            push_log('SALE', f"Sold {qty}× {item['name']} @ ₹{price} = ₹{total}", item['name'], total)
            return jsonify({'success': True, 'new_stock': items[idx]['currentStock'], 'total': total})
    return jsonify({'error': 'Item not found'}), 404

# ── logs ──────────────────────────────────────────────────────────────────────

@app.route('/api/logs', methods=['GET'])
def get_logs():
    date = request.args.get('date')
    logs = rj(LOG_FILE, [])
    if date:
        logs = [l for l in logs if l['date'] == date]
    return jsonify(list(reversed(logs)))

# ── day bill ──────────────────────────────────────────────────────────────────

@app.route('/api/bill', methods=['GET'])
def get_bill():
    date  = request.args.get('date', today())
    sales = rj(SALES_FILE, [])
    day   = [s for s in sales if s['date'] == date]
    return jsonify({'date': date, 'sales': day, 'grand_total': round(sum(s['total'] for s in day), 2)})

# ── purchases (buy for store) ─────────────────────────────────────────────────

@app.route('/api/items/bulk-price', methods=['POST'])
def bulk_price_update():
    """Increase price for all or category-filtered items."""
    data       = request.get_json()
    inc_type   = data.get('type', 'percent')   # 'percent' or 'flat'
    value      = float(data.get('value', 0))
    apply_to   = data.get('apply_to', 'all')   # 'all' or category name
    items      = rj(DATA_FILE, [])
    updated    = []
    for idx, item in enumerate(items):
        if apply_to != 'all' and item.get('category') != apply_to:
            continue
        old_price = float(item.get('unitPrice', 0))
        if inc_type == 'percent':
            new_price = round(old_price * (1 + value / 100), 2)
        else:
            new_price = round(old_price + value, 2)
        items[idx]['unitPrice'] = new_price
        updated.append({'name': item['name'], 'old': old_price, 'new': new_price})
        push_log('UPDATE', f"Price updated {item['name']}: ₹{old_price} → ₹{new_price}", item['name'])
    wj(DATA_FILE, items)
    return jsonify({'success': True, 'updated': updated})


@app.route('/api/purchases', methods=['GET'])
def get_purchases():
    date = request.args.get('date')
    data = rj(PURCHASES_FILE, [])
    if date:
        data = [p for p in data if p['date'] == date]
    return jsonify(data)

@app.route('/api/purchases', methods=['POST'])
def record_purchase():
    """Confirm a purchase: adds qty to stock and records in purchases + log."""
    cart  = request.get_json()   # list of {item_id, item_name, qty, cost_per_unit}
    items = rj(DATA_FILE, [])
    purchases = rj(PURCHASES_FILE, [])
    batch_id  = str(int(time.time() * 1000))
    grand_total = 0.0

    for entry in cart:
        iid  = entry['item_id']
        qty  = float(entry['qty'])
        cost = float(entry.get('cost_per_unit', 0))
        total = round(qty * cost, 2)
        grand_total += total

        for idx, item in enumerate(items):
            if item['id'] == iid:
                items[idx]['currentStock'] = item['currentStock'] + qty
                wj(DATA_FILE, items)
                purchases.append({
                    'id':           batch_id + '_' + iid,
                    'batch_id':     batch_id,
                    'timestamp':    now_iso(),
                    'date':         today(),
                    'item_id':      iid,
                    'item_name':    item['name'],
                    'category':     item.get('category', ''),
                    'qty':          qty,
                    'cost_per_unit': cost,
                    'total':        total
                })
                push_log('RESTOCK', f"Purchased {qty}× {item['name']} @ ₹{cost} = ₹{total}", item['name'], total)
                break

    wj(PURCHASES_FILE, purchases)
    return jsonify({'success': True, 'grand_total': round(grand_total, 2)})

@app.route('/api/purchase-bill', methods=['GET'])
def get_purchase_bill():
    date = request.args.get('date', today())
    data = rj(PURCHASES_FILE, [])
    day  = [p for p in data if p['date'] == date]
    return jsonify({'date': date, 'purchases': day, 'grand_total': round(sum(p['total'] for p in day), 2)})

# ── Gemini AI advisor ─────────────────────────────────────────────────────────

@app.route('/api/ai/advice', methods=['POST'])
def ai_advice():
    """Send inventory snapshot to Gemini and get smart advice."""
    try:
        items = rj(DATA_FILE, [])
        sales = rj(SALES_FILE, [])
        today_sales = [s for s in sales if s['date'] == today()]

        # Build context for Gemini
        inventory_summary = []
        for item in items:
            ds = item.get('dailySales', 1)
            stock = item.get('currentStock', 0)
            days_left = round(stock / ds, 1) if ds > 0 else 999
            inventory_summary.append(
                f"- {item['name']} ({item.get('category','')}): {stock} units, "
                f"{ds}/day, ~{days_left} days left, lead time {item.get('leadTime',2)}d, "
                f"price ₹{item.get('unitPrice',0)}"
            )

        today_revenue = sum(s['total'] for s in today_sales)
        question = request.get_json().get('question', 'Give me a full inventory health report and reorder advice.')

        prompt = f"""You are an AI assistant for a small Indian grocery store (kirana shop) owner. Use Indian Rupees (₹) for all prices.

Current inventory:
{chr(10).join(inventory_summary) if inventory_summary else 'No items yet.'}

Today's revenue so far: ₹{today_revenue:.2f} from {len(today_sales)} sales.

Owner's question: {question}

Give practical, specific advice. Be concise. Use bullet points. Mention item names directly.
If stock is critical (runs out before restock), flag it urgently.
Suggest exact reorder quantities where relevant. Use ₹ for all amounts."""

        # Try models in order — fallback if quota hit
        models_to_try = ['gemini-1.5-flash', 'gemini-1.5-flash-8b', 'gemini-pro']
        last_err = ''
        for model in models_to_try:
            try:
                response = _gemini_client.models.generate_content(model=model, contents=prompt)
                return jsonify({'advice': response.text, 'model': model})
            except Exception as me:
                last_err = str(me)
                if '429' in str(me) or 'RESOURCE_EXHAUSTED' in str(me):
                    time.sleep(2)
                    continue
                break
        return jsonify({'advice': f'⚠️ Gemini quota exceeded. Please wait a minute and try again.\n\nDetails: {last_err[:200]}'}), 200

    except Exception as e:
        return jsonify({'advice': f'⚠️ AI error: {str(e)[:300]}'}), 200

if __name__ == '__main__':
    app.run(debug=True)
