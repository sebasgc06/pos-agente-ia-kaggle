const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

const PRODUCT_FILE = path.join(__dirname, 'productos.json');
const SALES_FILE = path.join(__dirname, 'ventas.json');

// Helper to read JSON files safely
function readJSON(filePath, defaultValue = []) {
  try {
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2));
      return defaultValue;
    }
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error(`Error reading file ${filePath}:`, error);
    return defaultValue;
  }
}

// Helper to write JSON files safely
function writeJSON(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    console.error(`Error writing file ${filePath}:`, error);
    return false;
  }
}

// Ensure database files exist
readJSON(PRODUCT_FILE, { productos: [] });
readJSON(SALES_FILE, []);

// --- PRODUCT API ---

// GET /api/productos
app.get('/api/productos', (req, res) => {
  const data = readJSON(PRODUCT_FILE, { productos: [] });
  res.json(data.productos);
});

// POST /api/productos (Add or edit)
app.post('/api/productos', (req, res) => {
  const { id, nombre, precio, stock } = req.body;
  if (!id || !nombre || precio === undefined || stock === undefined) {
    return res.status(400).json({ error: 'Faltan campos requeridos (id, nombre, precio, stock).' });
  }

  const numPrecio = parseFloat(precio);
  const numStock = parseInt(stock, 10);

  if (isNaN(numPrecio) || numPrecio < 0) {
    return res.status(400).json({ error: 'El precio debe ser un número positivo.' });
  }
  if (isNaN(numStock) || numStock < 0) {
    return res.status(400).json({ error: 'El stock debe ser un entero no negativo.' });
  }

  const db = readJSON(PRODUCT_FILE, { productos: [] });
  const index = db.productos.findIndex(p => p.id === id);

  const productData = {
    id: id.trim(),
    nombre: nombre.trim(),
    precio: numPrecio,
    stock: numStock
  };

  if (index !== -1) {
    // Edit existing product
    db.productos[index] = productData;
  } else {
    // Add new product
    // Check if ID is unique
    db.productos.push(productData);
  }

  if (writeJSON(PRODUCT_FILE, db)) {
    res.json({ success: true, producto: productData });
  } else {
    res.status(500).json({ error: 'Error al guardar el producto en el servidor.' });
  }
});

// DELETE /api/productos/:id
app.delete('/api/productos/:id', (req, res) => {
  const id = req.params.id;
  const db = readJSON(PRODUCT_FILE, { productos: [] });
  const initialLength = db.productos.length;
  db.productos = db.productos.filter(p => p.id !== id);

  if (db.productos.length === initialLength) {
    return res.status(404).json({ error: 'Producto no encontrado.' });
  }

  if (writeJSON(PRODUCT_FILE, db)) {
    res.json({ success: true, message: `Producto ${id} eliminado.` });
  } else {
    res.status(500).json({ error: 'Error al guardar cambios en el servidor.' });
  }
});

// --- SALES API ---

// GET /api/ventas
app.get('/api/ventas', (req, res) => {
  const ventas = readJSON(SALES_FILE, []);
  res.json(ventas);
});

// POST /api/ventas (Checkout)
app.post('/api/ventas', (req, res) => {
  const { items, metodoPago } = req.body; // items: [{ id, cantidad }]

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Se requiere una lista de productos para realizar la venta.' });
  }

  const db = readJSON(PRODUCT_FILE, { productos: [] });
  const ventas = readJSON(SALES_FILE, []);

  const saleItems = [];
  let total = 0;

  // 1. Verify stock and calculate total
  for (const item of items) {
    const product = db.productos.find(p => p.id === item.id);
    if (!product) {
      return res.status(404).json({ error: `Producto con ID ${item.id} no existe en el inventario.` });
    }

    const qty = parseInt(item.cantidad, 10);
    if (isNaN(qty) || qty <= 0) {
      return res.status(400).json({ error: `Cantidad inválida para el producto ${product.nombre}.` });
    }

    if (product.stock < qty) {
      return res.status(400).json({ error: `Stock insuficiente para ${product.nombre}. Disponible: ${product.stock}, Solicitado: ${qty}.` });
    }

    const subtotal = product.precio * qty;
    total += subtotal;

    saleItems.push({
      id: product.id,
      nombre: product.nombre,
      precio: product.precio,
      cantidad: qty,
      subtotal: subtotal
    });
  }

  // 2. Deduct stock and commit changes
  for (const item of items) {
    const product = db.productos.find(p => p.id === item.id);
    product.stock -= parseInt(item.cantidad, 10);
  }

  // Generate unique transaction ID
  const ticketId = 'TKT-' + Date.now().toString().slice(-6) + Math.floor(Math.random() * 10);

  const nuevaVenta = {
    ticketId,
    fecha: new Date().toISOString(),
    items: saleItems,
    total: parseFloat(total.toFixed(2)),
    metodoPago: metodoPago || 'Efectivo'
  };

  ventas.push(nuevaVenta);

  const writeProdSuccess = writeJSON(PRODUCT_FILE, db);
  const writeSaleSuccess = writeJSON(SALES_FILE, ventas);

  if (writeProdSuccess && writeSaleSuccess) {
    res.json({ success: true, venta: nuevaVenta });
  } else {
    res.status(500).json({ error: 'Error al procesar la venta en la base de datos.' });
  }
});

// --- POS CONVERSATIONAL AGENT NLP ---

const ADMIN_PIN = '1234';

// Helper function to remove accents and convert to lower case for comparison
function cleanString(str) {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

// Security PIN verification helper
function verifyAdminPin(msg) {
  // Check for "pin [4 digits]" (e.g. "pin 1234" or "pin: 1234")
  const match = msg.match(/pin\s*[:\-=]?\s*(\d{4})/i);
  if (match) {
    return {
      valid: match[1] === ADMIN_PIN,
      provided: true
    };
  }

  // Try to find a 4-digit number at the end of the message (e.g. "coca-cola 1234")
  const endMatch = msg.match(/\b(\d{4})$/);
  if (endMatch) {
    return {
      valid: endMatch[1] === ADMIN_PIN,
      provided: true
    };
  }

  return {
    valid: false,
    provided: false
  };
}

app.post('/api/chat', (req, res) => {
  const { message } = req.body;
  if (!message) {
    return res.status(400).json({ error: 'El mensaje no puede estar vacío.' });
  }

  const cleanMsg = cleanString(message);
  const db = readJSON(PRODUCT_FILE, { productos: [] });
  const products = db.productos;

  let responseText = '';
  let responseData = null;
  let actionType = 'chat'; // 'chat', 'sale', 'product_list', 'low_stock', 'add_product'

  // Helper helper to search for a product in query
  function findProductInText(text, productList) {
    const cleanText = cleanString(text);

    // Try exact matching by ID first
    for (const prod of productList) {
      if (cleanText.includes(cleanString(prod.id))) {
        return prod;
      }
    }

    // Try substring matching on name (longer names first to avoid partial conflicts like "Coca-Cola 600ml" vs "Coca-Cola")
    const sortedProds = [...productList].sort((a, b) => b.nombre.length - a.nombre.length);
    for (const prod of sortedProds) {
      const cleanProdName = cleanString(prod.nombre);
      if (cleanText.includes(cleanProdName) || cleanProdName.includes(cleanText)) {
        return prod;
      }
    }

    // Try word-based prefix and plural-friendly matching (e.g. "jabon" and "jabones")
    const getWords = (str) => {
      return cleanString(str)
        .replace(/[^a-z0-9\s\-]/g, ' ')
        .split(/[\s\-]+/)
        .filter(w => w.length > 2); // only words with 3+ chars
    };

    const textWords = getWords(text);

    for (const prod of sortedProds) {
      const prodWords = getWords(prod.nombre);

      for (const tWord of textWords) {
        for (const pWord of prodWords) {
          if (tWord.includes(pWord) || pWord.includes(tWord)) {
            return prod;
          }
        }
      }
    }

    return null;
  }

  const isRestockCmd = !cleanMsg.includes('precio') && !cleanMsg.includes('costo') && (cleanMsg.includes('anadir') || cleanMsg.includes('agregar') || cleanMsg.includes('reabastecer') || cleanMsg.includes('sumar') || cleanMsg.includes('mas unidades') || cleanMsg.includes('unidades a') || cleanMsg.includes('unidades de'));
  const isNewProductCmd = (cleanMsg.includes('agregar un producto') || cleanMsg.includes('agrega un producto') || cleanMsg.includes('nuevo producto') || cleanMsg.includes('crear producto') || (cleanMsg.includes('producto') && (cleanMsg.includes('precio') || cleanMsg.includes('costo'))));

  // 1. HELP COMMAND
  if (cleanMsg.includes('ayuda') || cleanMsg.includes('que haces') || cleanMsg.includes('comandos') || cleanMsg.includes('help') || cleanMsg.includes('que puedes hacer')) {
    responseText = `¡Hola! Soy tu asistente de Punto de Venta. Puedo ayudarte a realizar las siguientes operaciones de forma directa:

*   **Consultar stock**: Pregúntame *"¿Cuánto stock queda de Coca-Cola?"* o *"¿Cuántos Jabones Zote hay?"*.
*   **Consultar precios**: Pregúntame *"¿Cuánto cuesta la Caja de Dulces?"* o *"Precio de Sabritas"*.
*   **Productos con bajo stock**: Escribe *"Bajo stock"* o *"¿Qué productos están agotándose?"*.
*   **Reporte de inventario completo**: Escribe *"Dame un reporte de inventario"*.
*   **Resumen financiero de ventas**: Escribe *"Dame mi resumen financiero"*.
*   **Registrar ventas**: Escribe *"Vender 3 Coca-Colas"* o *"Registra venta de 1 Jabón Zote"*.
*   **Reabastecer stock (Requiere PIN)**: Escribe *"Añadir 10 unidades a Coca-Cola PIN 1234"*.
*   **Agregar productos nuevos (Requiere PIN)**: Escribe *"Agrega un producto: Agua Ciel, precio 15, stock 50 PIN 1234"*.`;
  }
  else if (cleanMsg.includes('resumen financiero') || cleanMsg.includes('reporte financiero') || cleanMsg.includes('resumen de ventas')) {
    const report = generateFinancialReport(SALES_FILE);
    actionType = 'financial_report';
    responseData = report.data;
    responseText = report.text;
  }
  // 1.5 RESTOCK PRODUCT (Requires PIN)
  else if (isRestockCmd) {
    const pinCheck = verifyAdminPin(message); // check original message for exact PIN case/digits

    if (!pinCheck.provided) {
      responseText = `⚠️ **Acción Administrativa**: Para añadir unidades al stock, debes ingresar tu PIN de seguridad.
*Ejemplo:* *"Añadir 10 unidades a Coca-Cola PIN 1234"*`;
    } else if (!pinCheck.valid) {
      responseText = `❌ **Error de Seguridad**: PIN de administración incorrecto. Operación de reabastecimiento cancelada.`;
    } else {
      const match = cleanMsg.match(/(?:anadir|agregar|reabastecer|sumar)\s+(\d+)\s*(?:unidades|unidad|pz|pzs)?\s*(?:a|de|en)?\s*(.+)/i) || cleanMsg.match(/(\d+)\s*(?:unidades|unidad|pz|pzs)?\s*(?:a|de|en)?\s*(.+)/i);
      if (match) {
        const qty = parseInt(match[1], 10);
        let searchSegment = match[2]
          .replace(/pin\s*\d{4}/gi, '')
          .replace(/\b\d{4}$/, '')
          .trim();

        const product = findProductInText(searchSegment, products);

        if (product) {
          const oldStock = product.stock;
          product.stock += qty;

          if (writeJSON(PRODUCT_FILE, db)) {
            actionType = 'restock';
            responseData = product;
            responseText = `✅ **¡Reabastecimiento exitoso!**
Se han añadido **${qty}** unidades al producto **${product.nombre}** (ID: \`${product.id}\`).

*   **Stock anterior**: ${oldStock} unidades
*   **Stock actual**: **${product.stock}** unidades.`;
          } else {
            responseText = `❌ Ocurrió un error interno en el servidor al guardar el reabastecimiento.`;
          }
        } else {
          responseText = `No encontré ningún producto en el catálogo que coincida con "${searchSegment}" para realizar el reabastecimiento.`;
        }
      } else {
        responseText = `Por favor especifica la cantidad y el producto a reabastecer (Ej: *"Añadir 10 unidades a Coca-Cola PIN 1234"*).`;
      }
    }
  }
  // 2. LOW STOCK INQUIRY
  else if (cleanMsg.includes('bajo stock') || cleanMsg.includes('agotandose') || cleanMsg.includes('pocas unidades') || cleanMsg.includes('por terminar') || cleanMsg.includes('reabastecer')) {
    const lowStockList = products.filter(p => p.stock < 10);
    actionType = 'low_stock';
    responseData = lowStockList;
    if (lowStockList.length > 0) {
      responseText = `He encontrado **${lowStockList.length}** productos con bajo stock (menos de 10 unidades):

${lowStockList.map(p => `*   **${p.nombre}** (ID: \`${p.id}\`): **${p.stock}** unidades disponibles (Precio: $${p.precio.toFixed(2)})`).join('\n')}

¿Te gustaría generar un pedido o actualizar sus cantidades?`;
    } else {
      responseText = `¡Buenas noticias! Todos los productos en el inventario tienen un stock saludable (10 o más unidades disponibles).`;
    }
  }
  // 3. INVENTORY REPORT
  else if (cleanMsg.includes('reporte de inventario') || cleanMsg.includes('reporte inventario') || cleanMsg.includes('resumen de inventario') || cleanMsg.includes('resumen inventario')) {
    actionType = 'product_list';
    responseData = products;

    const totalItems = products.reduce((acc, p) => acc + p.stock, 0);
    const totalVal = products.reduce((acc, p) => acc + (p.precio * p.stock), 0);

    responseText = `📊 **Reporte de Inventario Completo**
Total de productos registrados: **${products.length}**
Existencias totales en almacén: **${totalItems}** unidades
Valor estimado del inventario: **$${totalVal.toFixed(2)}**

**Listado de Productos:**
${products.map(p => {
      let warn = '';
      if (p.stock === 0) warn = ' ⚠️ **(AGOTADO)**';
      else if (p.stock < 10) warn = ' ⚠️ **(Bajo Stock)**';
      return `*   \`[${p.id}]\` **${p.nombre}** — Precio: $${p.precio.toFixed(2)} — Stock: **${p.stock}** pz${warn}`;
    }).join('\n')}`;
  }
  // 4. FINANCIAL REPORT (resumen financiero)
  else if (cleanMsg.includes('resumen financiero') || cleanMsg.includes('reporte financiero') || cleanMsg.includes('resumen de ventas') || cleanMsg.includes('reporte de ventas') || cleanMsg.includes('resumen de venta')) {
    const sales = readJSON(SALES_FILE, []);
    actionType = 'financial_report';
    responseData = sales;

    const totalRevenue = sales.reduce((acc, s) => acc + s.total, 0);
    let totalItemsSold = 0;
    const itemMap = {};

    sales.forEach(s => {
      s.items.forEach(item => {
        totalItemsSold += item.cantidad;
        itemMap[item.nombre] = (itemMap[item.nombre] || 0) + item.cantidad;
      });
    });

    const sortedItems = Object.entries(itemMap)
      .sort((a, b) => b[1] - a[1]);

    const topSellingText = sortedItems.length > 0
      ? sortedItems.slice(0, 5).map(([name, qty], index) => `${index + 1}. **${name}** (x${qty} unidades)`).join('\n')
      : 'Aún no se registran artículos vendidos.';

    responseText = `💰 **Resumen Financiero de Ventas**
*   **Ingresos Totales (Ventas)**: **$${totalRevenue.toFixed(2)}**
*   **Artículos Totales Vendidos**: **${totalItemsSold}** unidades
*   **Total de Tickets Procesados**: **${sales.length}** transacciones

📈 **Productos Más Vendidos (Top 5)**:
${topSellingText}`;
  }

  // 6. SELL PRODUCT (Natural language checkout)
  else if (
    cleanMsg.includes('vender') ||
    cleanMsg.includes('venta') ||
    cleanMsg.includes('cobra') ||
    cleanMsg.includes('vende') ||
    cleanMsg.includes('descuenta') ||
    cleanMsg.includes('vendi') ||
    cleanMsg.includes('vendido') ||
    cleanMsg.includes('vendimos') ||
    cleanMsg.includes('saque') ||
    cleanMsg.includes('saca')
  ) {
    // Extract quantity
    const qtyMatch = cleanMsg.match(/(\d+)/);
    const cantidad = qtyMatch ? parseInt(qtyMatch[1], 10) : 1;

    // Remove the quantity and action words to search for the product
    let searchSegment = cleanMsg
      .replace('vender', '')
      .replace('venta', '')
      .replace('cobra', '')
      .replace('vende', '')
      .replace('registra', '')
      .replace('descuenta', '')
      .replace('vendi', '')
      .replace('vendido', '')
      .replace('vendimos', '')
      .replace('saque', '')
      .replace('saca', '')
      .replace(cantidad.toString(), '');
    const product = findProductInText(searchSegment, products);

    if (product) {
      if (product.stock >= cantidad) {
        // Create the sale
        const ventas = readJSON(SALES_FILE, []);
        const subtotal = product.precio * cantidad;
        const ticketId = 'TKT-' + Date.now().toString().slice(-6) + Math.floor(Math.random() * 10);

        const nuevaVenta = {
          ticketId,
          fecha: new Date().toISOString(),
          items: [{
            id: product.id,
            nombre: product.nombre,
            precio: product.precio,
            cantidad: cantidad,
            subtotal: subtotal
          }],
          total: parseFloat(subtotal.toFixed(2)),
          metodoPago: 'Asistente Virtual'
        };

        // Deduct stock
        product.stock -= cantidad;

        const writeProdSuccess = writeJSON(PRODUCT_FILE, db);
        const writeSaleSuccess = writeJSON(SALES_FILE, ventas.concat(nuevaVenta));

        if (writeProdSuccess && writeSaleSuccess) {
          actionType = 'sale';
          responseData = { venta: nuevaVenta, productoActualizado: product };
          responseText = `✅ **¡Venta registrada con éxito!**
Has vendido **${cantidad}** unidad(es) de **${product.nombre}**.

*   **Total de la venta**: $${subtotal.toFixed(2)}
*   **Ticket ID**: \`${ticketId}\`
*   **Stock restante**: **${product.stock}** unidades.`;
        } else {
          responseText = `❌ Lo siento, ocurrió un error interno en el servidor al intentar guardar la transacción.`;
        }
      } else {
        responseText = `⚠️ **Stock insuficiente** para **${product.nombre}**. Solicistaste ${cantidad} unidades, pero solo quedan **${product.stock}** en existencia.`;
      }
    } else {
      responseText = `No encontré ningún producto que coincida en tu solicitud de venta. Por favor especifica bien el producto (por ejemplo: *"Vende 2 Coca-Cola"* o *"Registrar venta de 1 Jabón Zote"*).`;
    }
  }
  // 7. ADD NEW PRODUCT (Requires PIN)
  else if (isNewProductCmd) {
    const pinCheck = verifyAdminPin(message);

    if (!pinCheck.provided) {
      responseText = `⚠️ **Acción Administrativa**: Para registrar un nuevo producto, debes ingresar tu PIN de seguridad.
*Ejemplo:* *"Agrega un producto: Agua Ciel, precio 15, stock 50 PIN 1234"*`;
    } else if (!pinCheck.valid) {
      responseText = `❌ **Error de Seguridad**: PIN de administración incorrecto. Creación de producto cancelada.`;
    } else {
      const prices = cleanMsg.match(/(?:precio|costo|cuesta|valora?)\s*(\d+(?:\.\d+)?)/i);
      const stocks = cleanMsg.match(/(?:stock|cantidad|inventario|existen?cia?s?)\s*(\d+)/i);

      let precio = prices ? parseFloat(prices[1]) : 10.0;
      let stock = stocks ? parseInt(stocks[1], 10) : 5;

      let nameSegment = message.replace(/agregar un producto|agrega un producto|crear un producto|nuevo producto/gi, '')
        .replace(/agregar|agrega|añadir|anadir|crear|producto|nuevo/gi, '');
      if (prices) nameSegment = nameSegment.replace(new RegExp(`(?:precio|costo|cuesta|valora?)\\s*${prices[1]}`, 'gi'), '');
      if (stocks) nameSegment = nameSegment.replace(new RegExp(`(?:stock|cantidad|inventario|existen?cia?s?)\\s*${stocks[1]}`, 'gi'), '');
      nameSegment = nameSegment.replace(/pin\s*\d{4}/gi, '').replace(/\b\d{4}$/, '');
      nameSegment = nameSegment.replace(/[,;:]/g, ' ').replace(/con|y|de|un/gi, ' ').replace(/\s+/g, ' ').trim();

      if (nameSegment.length < 3) {
        responseText = `Parece que quieres agregar un producto nuevo, pero no logré identificar un nombre válido. 
Por favor usa el formato: *"Agregar [Nombre del producto], precio [X], stock [Y] PIN 1234"*`;
      } else {
        // Check if product already exists
        const duplicate = products.find(p => cleanString(p.nombre) === cleanString(nameSegment));
        if (duplicate) {
          responseText = `⚠️ El producto **${duplicate.nombre}** ya existe en el inventario con el ID \`${duplicate.id}\`.`;
        } else {
          // Generate ID
          let maxId = 0;
          products.forEach(p => {
            const idInt = parseInt(p.id, 10);
            if (!isNaN(idInt) && idInt > maxId) maxId = idInt;
          });
          const newId = (maxId + 1).toString().padStart(3, '0');

          const nuevoProd = {
            id: newId,
            nombre: nameSegment,
            precio: precio,
            stock: stock
          };

          products.push(nuevoProd);
          if (writeJSON(PRODUCT_FILE, db)) {
            actionType = 'add_product';
            responseData = nuevoProd;
            responseText = `✨ **¡Producto agregado al inventario!**
He registrado el siguiente producto nuevo:

*   **ID**: \`${nuevoProd.id}\`
*   **Nombre**: *${nuevoProd.nombre}*
*   **Precio**: $${nuevoProd.precio.toFixed(2)}
*   **Stock Inicial**: **${nuevoProd.stock}** unidades.`;
          } else {
            responseText = `❌ Ocurrió un error en el servidor al intentar agregar el producto.`;
          }
        }
      }
    }
  }
  // 6. QUERY STOCK OR PRICE
  else {
    const isStockQuery = cleanMsg.includes('stock') || cleanMsg.includes('cuant') || cleanMsg.includes('qued') || cleanMsg.includes('exist') || cleanMsg.includes('tienes') || cleanMsg.includes('hay');
    const isPriceQuery = cleanMsg.includes('precio') || cleanMsg.includes('cuesta') || cleanMsg.includes('valor') || cleanMsg.includes('cuanto vale') || cleanMsg.includes('costo');

    const product = findProductInText(cleanMsg, products);

    if (product) {
      if (isPriceQuery && !isStockQuery) {
        responseText = `El precio de **${product.nombre}** (ID: \`${product.id}\`) es de **$${product.precio.toFixed(2)}**.`;
      } else if (isStockQuery) {
        let warning = '';
        if (product.stock === 0) warning = ' ⚠️ **¡PRODUCTO AGOTADO!**';
        else if (product.stock < 10) warning = ' ⚠️ **¡Bajo stock!**';

        responseText = `Actualmente quedan **${product.stock}** unidad(es) de **${product.nombre}** en inventario.${warning}

*   **Precio**: $${product.precio.toFixed(2)}
*   **ID del producto**: \`${product.id}\``;
      } else {
        // Just general product info
        responseText = `Información de **${product.nombre}**:
*   **ID**: \`${product.id}\`
*   **Precio**: $${product.precio.toFixed(2)}
*   **Stock actual**: **${product.stock}** unidades.`;
      }
      actionType = 'product_info';
      responseData = product;
    } else {
      // If we got here, it's unrecognized
      responseText = `No estoy seguro de cómo ayudarte con eso. 😅
Intenta preguntarme algo sobre el inventario, como:
*   *"¿Cuánto stock queda de Coca-Cola?"*
*   *"¿Qué productos tienen bajo stock?"*
*   *"Vende 2 Jabón Zote"*
*   *"Agrega un producto: Galletas Oreo, precio 16.50, stock 30"*

Escribe **"ayuda"** para ver una lista detallada de comandos.`;
    }
  }

  res.json({
    message: responseText,
    action: actionType,
    data: responseData
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
// Función para generar un reporte financiero formateado para el chat
function generateFinancialReport(salesFilePath) {
  try {
    // Leer ventas desde el archivo JSON
    const sales = readJSON(salesFilePath, []);

    if (!sales || sales.length === 0) {
      return {
        text: `💰 **Resumen Financiero de Ventas**\n\nNo hay ventas registradas en el sistema aún.`,
        data: []
      };
    }

    let totalRevenue = 0;
    let totalItemsSold = 0;
    const itemMap = {};

    // Calcular totales y acumular ventas por producto
    sales.forEach(sale => {
      totalRevenue += sale.total || 0;
      if (Array.isArray(sale.items)) {
        sale.items.forEach(item => {
          const qty = parseInt(item.cantidad, 10) || 0;
          totalItemsSold += qty;
          itemMap[item.nombre] = (itemMap[item.nombre] || 0) + qty;
        });
      }
    });

    // Obtener el Top 3 de productos más vendidos
    const top3Items = Object.entries(itemMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);

    const top3Text = top3Items.length > 0
      ? top3Items.map(([name, qty], index) => `  ${index + 1}. **${name}** (${qty} pz)`).join('\n')
      : '  *Sin productos registrados*';

    // Construir mensaje amigable para el chat
    const responseText = `💰 **Resumen Financiero de Ventas**

* **Ingresos Totales**: **$${totalRevenue.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**
* **Total de Unidades Vendidas**: **${totalItemsSold}** pz
* **Transacciones Procesadas**: **${sales.length}** tickets

🏆 **Top 3 Productos Más Vendidos**:
${top3Text}`;

    return {
      text: responseText,
      data: sales
    };
  } catch (error) {
    console.error('Error al generar el reporte financiero:', error);
    return {
      text: `❌ Ocurrió un error al procesar el resumen financiero.`,
      data: null
    };
  }
}
