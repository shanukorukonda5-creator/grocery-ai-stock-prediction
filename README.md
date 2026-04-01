# GroceryAI — Smart Stock Manager (Gemini Powered)

AI-powered inventory management for small grocery stores. Log stock, record sales, get Gemini AI advice, view full activity logs, and print end-of-day bills.

## Setup

**1. Install dependencies**
```bash
pip install -r requirements.txt
```

**2. Get a Gemini API key**
- Go to https://aistudio.google.com/app/apikey
- Create a free API key

**3. Add your key to `.env`**
```
GEMINI_API_KEY=your_key_here
```

**4. Run**
```bash
python app.py
```

**5. Open browser**
```
http://localhost:5000
```

## Features

- Dashboard — AI stock predictions with color-coded urgency cards
- Log Stock — add/edit items with daily sales rate and lead time
- Record Sale — log sales, auto-deducts from stock
- Reorder — AI-calculated reorder quantities and costs
- History — full activity log stack (add/edit/delete/sale) with date filter
- Day Bill — printable end-of-day sales summary
- Ask AI — chat with Gemini about your inventory in real time

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/items` | All stock items |
| POST | `/api/items` | Add item |
| PUT | `/api/items/<id>` | Update item |
| DELETE | `/api/items/<id>` | Delete item |
| GET | `/api/sales?date=` | Sales (optional date filter) |
| POST | `/api/sales` | Record a sale |
| GET | `/api/logs?date=` | Activity log stack |
| GET | `/api/bill?date=` | Day bill summary |
| POST | `/api/ai/advice` | Ask Gemini AI |
