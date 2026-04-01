path = 'templates/index.html'
c = open(path, encoding='utf-8').read()

cats = [
    ('Dairy',      '🥛'),
    ('Bakery',     '🍞'),
    ('Produce',    '🥦'),
    ('Meat',       '🥩'),
    ('Beverages',  '🧃'),
    ('Snacks',     '🍿'),
    ('Frozen',     '🧊'),
    ('Household',  '🧹'),
    ('Stationary', '📝'),
    ('Other',      '📦'),
]

for name, emoji in cats:
    old = f'data-value="{name}">{name}</div>'
    new = f'data-value="{name}">{emoji} {name}</div>'
    c = c.replace(old, new)

open(path, 'w', encoding='utf-8').write(c)
print('Done')
