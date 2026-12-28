// Generado desde el contrato OpenAPI. No editar: `pnpm --filter @pos/server contract:generate`.

export interface paths {
    "/api/auth/sign-in/email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Iniciar sesión con correo y contraseña
         * @description Responde la cookie de sesión en `Set-Cookie`. La app móvil usa `@better-auth/expo`, que la guarda y envía su esquema en `expo-origin`.
         */
        post: operations["signInWithEmail"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/sign-out": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cerrar la sesión */
        post: operations["signOut"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** La API está viva */
        get: operations["getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** La API puede atender peticiones */
        get: operations["getReady"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Quién soy, en qué organización y con qué rol */
        get: operations["getMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Dónde debe entrar quien tiene sesión: al sistema, al alta del negocio o bloqueado */
        get: operations["getMeAccess"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/email-confirmation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Si falta confirmar mi correo para recibir el aviso de vencimientos, para que la web y la app lo recuerden. Solo el propietario */
        get: operations["getEmailConfirmation"];
        put?: never;
        /** Reenviar a mi correo el enlace para confirmarlo, que dura 7 días; solo sirve el último. Es también «Intentar otra vez» de un correo frenado por un rebote o una queja: si el enlace sale, la dirección deja de estar frenada y queda sin confirmar hasta que lo abra. Solo el propietario. 3 por hora; después 429 con Retry-After. 409 si ya está confirmado y no está frenado y 503 si POS no envía correos o ya envió los del día (tope de 80, se intenta al día siguiente). Sin Idempotency-Key: repetirlo envía otro enlace */
        post: operations["resendEmailConfirmation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notice-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Si recibo por correo el aviso de vencimientos en este negocio, y a qué correo. Solo el propietario; el administrador recibe 403 */
        get: operations["getNoticePreferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Encender o apagar mi aviso de vencimientos por correo. Solo cambia el mío, no el de otro propietario del negocio. Solo el propietario. Deja su registro en la Bitácora; guardar el mismo valor no deja nada. Sin Idempotency-Key: repetirlo deja lo mismo */
        patch: operations["updateNoticePreferences"];
        trace?: never;
    };
    "/api/v1/notice-unsubscribe": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ver de qué negocio es el aviso del enlace para dejar de recibir el correo, sin iniciar sesión: el token firmado es la credencial. No cambia nada. 404, sin decir de quién era, si el token está alterado o ya no sirve */
        get: operations["previewNoticeUnsubscribe"];
        put?: never;
        /** Apagar el aviso de vencimientos de quien firma el token, solo en ese negocio, sin iniciar sesión. El token va en el cuerpo o en la dirección (baja con un clic del correo, RFC 8058: el cuerpo del formulario se ignora). Deja su registro en la Bitácora a nombre del propietario. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si el token está alterado o ya no sirve */
        post: operations["applyNoticeUnsubscribe"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/email-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Recibir los avisos de Resend sobre los correos de POS, sin sesión: la credencial es la firma (svix-id, svix-timestamp y svix-signature, con 5 minutos de margen). Un rebote permanente, una queja por spam o un envío que Resend suprimió (`email.suppressed`) frenan los correos a esa dirección hasta que el propietario la confirme otra vez; un rebote temporal no. Los avisos de correos que no son de POS (la cuenta se comparte con Alfolí), de direcciones que no están en POS o repetidos responden 204 sin cambiar nada. 401 con la firma inválida, 422 si el cuerpo firmado no es JSON, 503 sin la clave de firma configurada o vacía. Sin Idempotency-Key */
        post: operations["receiveEmailEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/organizations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Crear mi organización, con sus catálogos según el giro, y quedar como propietario. Solo quien tiene sesión y no pertenece a ninguna (403). 10 intentos por hora, por persona y por IP; después 429 */
        post: operations["createOrganization"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Productos de la organización, por nombre */
        get: operations["listProducts"];
        put?: never;
        /** Crear un producto. Solo el propietario; 409 si el SKU o el código de barras ya existen */
        post: operations["createProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/products/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Detalle de un producto de la organización */
        get: operations["getProduct"];
        put?: never;
        post?: never;
        /** Eliminar (borrado suave) un producto. Solo el propietario; 409 si tiene compras o ventas */
        delete: operations["deleteProduct"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar un producto. Solo el propietario; un cambio de precio queda en la auditoría; 409 si el SKU o el código de barras ya existen */
        patch: operations["updateProduct"];
        trace?: never;
    };
    "/api/v1/images": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Subir la imagen de un producto (solo el propietario; 60 por hora y organización, después 429) */
        post: operations["uploadImage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/images/{key}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Una imagen de producto. Pública: su clave lleva un UUID imposible de adivinar */
        get: operations["getImage"];
        put?: never;
        post?: never;
        /** Descartar una imagen recién subida (solo el propietario). Si un producto ya la usa, no la borra */
        delete: operations["discardImage"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-methods": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Medios de pago de la organización, por nombre */
        get: operations["listPaymentMethods"];
        put?: never;
        /** Crear un método de pago. Solo el propietario; 409 si el nombre ya existe */
        post: operations["createPaymentMethod"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sellers/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El vendedor propio de la persona de la sesión. 404 si no tiene uno activo */
        get: operations["getOwnSeller"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sellers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Vendedores de la organización, por nombre */
        get: operations["listSellers"];
        put?: never;
        /** Crear un vendedor sin cuenta. Solo el propietario; 409 si el nombre ya existe */
        post: operations["createSeller"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/stores": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Tiendas por nombre: todas las de la organización para el propietario, solo la suya para el administrador */
        get: operations["listStores"];
        put?: never;
        /** Crear una tienda con su «Caja principal», en la misma operación. Solo el propietario */
        post: operations["createStore"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/cash-registers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Cajas por nombre: todas las de la organización para el propietario, solo las de su tienda para el administrador */
        get: operations["listCashRegisters"];
        put?: never;
        /** Crear una caja en una tienda. Solo el propietario */
        post: operations["createCashRegister"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Categorías de la organización, por nombre */
        get: operations["listCategories"];
        put?: never;
        /** Crear una categoría. Solo el propietario; 409 si el nombre ya existe */
        post: operations["createCategory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/brands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Marcas de la organización, por nombre */
        get: operations["listBrands"];
        put?: never;
        /** Crear una marca. Solo el propietario; 409 si el nombre ya existe */
        post: operations["createBrand"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/unit-measures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Unidades de medida de la organización, por nombre */
        get: operations["listUnitMeasures"];
        put?: never;
        /** Crear una unidad de medida. Solo el propietario; 409 si el nombre o la abreviación ya existen */
        post: operations["createUnitMeasure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/categories/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Eliminar una categoría. Solo el propietario; los productos que la usan la conservan */
        delete: operations["deleteCategory"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar una categoría. Solo el propietario; 409 si el nombre ya existe */
        patch: operations["updateCategory"];
        trace?: never;
    };
    "/api/v1/brands/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Eliminar una marca. Solo el propietario; los productos que la usan la conservan */
        delete: operations["deleteBrand"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar una marca. Solo el propietario; 409 si el nombre ya existe */
        patch: operations["updateBrand"];
        trace?: never;
    };
    "/api/v1/payment-methods/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Eliminar un método de pago. Solo el propietario; las ventas que lo usan lo conservan */
        delete: operations["deletePaymentMethod"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar un método de pago. Solo el propietario; 409 si el nombre ya existe */
        patch: operations["updatePaymentMethod"];
        trace?: never;
    };
    "/api/v1/sellers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Eliminar un vendedor. Solo el propietario; 403 si es el vendedor de una cuenta */
        delete: operations["deleteSeller"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar un vendedor. Solo el propietario; 403 si es el vendedor de una cuenta, 409 si el nombre ya existe */
        patch: operations["updateSeller"];
        trace?: never;
    };
    "/api/v1/unit-measures/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Eliminar una unidad de medida. Solo el propietario; 409 si algún producto la usa */
        delete: operations["deleteUnitMeasure"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar una unidad de medida. Solo el propietario; 409 si el nombre o la abreviación ya existen */
        patch: operations["updateUnitMeasure"];
        trace?: never;
    };
    "/api/v1/stores/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Una tienda. El propietario lee cualquiera; el administrador, solo la suya */
        get: operations["getStore"];
        put?: never;
        post?: never;
        /** Eliminar una tienda sin ventas ni saldos iniciales de clientes. Solo el propietario; 409 si tiene alguno */
        delete: operations["deleteStore"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar una tienda. Solo el propietario */
        patch: operations["updateStore"];
        trace?: never;
    };
    "/api/v1/cash-registers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Renombrar, desactivar o reactivar una caja; nunca se borra. Solo el propietario */
        patch: operations["updateCashRegister"];
        trace?: never;
    };
    "/api/v1/suppliers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Proveedores de la organización, por nombre. Solo el propietario */
        get: operations["listSuppliers"];
        put?: never;
        /** Crear un proveedor. Solo el propietario */
        post: operations["createSupplier"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/suppliers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Eliminar un proveedor. Solo el propietario; 422 si tiene compras */
        delete: operations["deleteSupplier"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar un proveedor. Solo el propietario */
        patch: operations["updateSupplier"];
        trace?: never;
    };
    "/api/v1/suppliers/{id}/statistics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Estadísticas de compras a un proveedor, como en la web. Solo el propietario */
        get: operations["getSupplierStatistics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/suppliers/{id}/purchases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Historial de compras a un proveedor, de la más reciente a la más antigua. Solo el propietario */
        get: operations["listSupplierPurchases"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/stock-movements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Movimientos de stock, del más reciente al más antiguo. Solo el propietario */
        get: operations["listStockMovements"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/stock-movements/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Un movimiento de stock, con la venta o la compra que lo generó y si se puede eliminar. Solo el propietario */
        get: operations["getStockMovement"];
        put?: never;
        post?: never;
        /** Eliminar el último movimiento de un producto y devolverle el stock que tenía antes. 409 si no es el último o si no se registró a mano (viene de una venta, de su anulación, de una compra o es una Entrada automática por venta sin stock). Solo el propietario */
        delete: operations["deleteStockMovement"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/stock-movements/entries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar una Entrada: suma las unidades al stock de cada producto. Solo el propietario */
        post: operations["recordStockEntry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/stock-movements/exits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar una Salida (daño, pérdida, consumo): resta las unidades. 409 si a algún producto no le alcanza el stock. Solo el propietario */
        post: operations["recordStockExit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/stock-movements/adjustments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un Ajuste: el stock de cada producto queda en la cantidad contada, aunque sea 0. Solo el propietario */
        post: operations["recordStockAdjustment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Compras de la más reciente a la más antigua, con filtros por estado, estado de pago, proveedor y fecha. Cada una trae lo pagado y su saldo por pagar. Solo el propietario */
        get: operations["listPurchases"];
        put?: never;
        /** Crear una compra pendiente a un proveedor. El número y el total los calcula el servidor; no cambia el stock. Solo el propietario */
        post: operations["createPurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Una compra con su proveedor y sus productos. Solo el propietario */
        get: operations["getPurchase"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/receive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Recibir una compra pendiente: cada producto suma su cantidad al stock como una Entrada. En el mismo paso, y en la misma transacción, puede registrar el pago de lo que falta (el total menos los anticipos) y un plan de pagos que cubra lo que quede: si algo falla no queda nada. Sin cuerpo, la compra queda debiendo lo que falte, sin plan; si los anticipos cubren el total, queda pagada. El costo de cada producto pasa a su promedio ponderado y la respuesta lista los que quedaron con Precio bajo el costo. 422 con un pago mayor que lo que falta, un medio de pago inactivo o de tipo crédito, o un plan inválido; 409 si no está pendiente o con un plan sobre una compra ya pagada. Solo el propietario */
        post: operations["receivePurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancelar una compra pendiente con su motivo. 409 si ya está cancelada o si fue recibida: para deshacer una recibida se registra una Salida o un Ajuste de stock. Solo el propietario */
        post: operations["cancelPurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un pago a una compra: a una recibida, por todo su saldo por pagar o una parte; a una pendiente, como anticipo que el saldo descuenta al recibirla. No pasa por la caja ni pide turno abierto, aunque el proveedor esté desactivado; queda en la Bitácora. 422 con monto de cero o menos o mayor que el saldo (o que el total menos los anticipos), fecha futura o medio de pago inactivo o de tipo crédito; 409 si la compra está cancelada o no tiene datos de pago. Solo el propietario */
        post: operations["recordPurchasePayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/payments/{paymentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar un pago a proveedor: borrado lógico, deja de contar y el saldo de la compra vuelve de inmediato. Con sus anticipos borrados, una compra pendiente ya se puede cancelar. Queda en la Bitácora cómo estaba el pago. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. 404 si el pago ya fue borrado, no es de esa compra o es de otra organización. Solo el propietario */
        delete: operations["deletePurchasePayment"];
        options?: never;
        head?: never;
        /** Corregir un pago a proveedor: monto, fecha, medio de pago o nota. Las mismas reglas de registrar, pero solo para lo que cambia: un pago conserva su medio aunque ya esté inactivo. El monto nuevo no puede dejar la compra pagada de más (422). El saldo de la compra cambia de inmediato. Queda en la Bitácora solo lo que cambió; una edición sin cambios no deja registro. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si el pago fue borrado, no es de esa compra o es de otra organización. Solo el propietario */
        patch: operations["updatePurchasePayment"];
        trace?: never;
    };
    "/api/v1/purchases/{id}/discounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar una rebaja del proveedor sobre una compra recibida o un saldo inicial: un monto y su motivo, por ejemplo 280.000 por 2 pares dañados. Baja el saldo por pagar, pero no es un pago: no cambia el stock, el costo promedio, la caja, el turno ni los reportes de dinero; los productos que se devuelven se sacan con una Salida. Si la compra tiene plan, cambian las últimas cuotas. El día es hoy en Colombia. Queda en la Bitácora. 422 con monto de cero o menos, mayor que el saldo por pagar o con más de dos decimales, o sin motivo; 409 si la compra está pendiente, cancelada o no tiene datos de pago. Solo el propietario */
        post: operations["recordPurchaseDiscount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/discounts/{discountId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar una rebaja: borrado lógico, deja de contar y el saldo de la compra vuelve de inmediato, con sus cuotas. Queda en la Bitácora cómo estaba. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. 404 si la rebaja ya fue borrada, no es de esa compra o es de otra organización. Solo el propietario */
        delete: operations["deletePurchaseDiscount"];
        options?: never;
        head?: never;
        /** Corregir una rebaja: monto o motivo. El monto nuevo llega hasta el saldo por pagar más la propia rebaja (422 si pasa). El saldo y las cuotas cambian de inmediato. Queda en la Bitácora solo lo que cambió; una edición sin cambios no deja registro. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si la rebaja fue borrada, no es de esa compra o es de otra organización. Solo el propietario */
        patch: operations["updatePurchaseDiscount"];
        trace?: never;
    };
    "/api/v1/purchases/{id}/payment-plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Definir o cambiar el plan de pagos de una compra recibida: valor de la cuota, frecuencia y primera fecha. Solo se guarda la regla; las cuotas cubren el saldo por pagar de este momento y la última es lo que reste. Queda en la Bitácora. 422 sin valor de cuota (salvo una sola vez), con fecha inválida o con más de 120 cuotas; 409 si la compra está pendiente, cancelada, pagada o sin datos de pago. Sin `Idempotency-Key`: repetirlo deja el mismo plan. Solo el propietario */
        post: operations["setPurchasePaymentPlan"];
        /** Quitar el plan de pagos de una compra: el saldo sigue sumando a lo que se debe, pero nunca sale vencido. Queda en la Bitácora; sin plan no cambia nada. Solo el propietario */
        delete: operations["removePurchasePaymentPlan"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/opening-balances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Anotar un saldo inicial: lo que ya se le debía a un proveedor por mercancía que no está en POS, con monto, fecha, nota y plan opcional. No mueve el stock ni el costo promedio; se paga, se planea y se consulta igual que una compra recibida (`/purchases/{id}`). 422 con monto de cero o menos, fecha futura o proveedor que no existe. Queda en la Bitácora. Solo el propietario */
        post: operations["createOpeningBalance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/opening-balances/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar un saldo inicial sin pagos: borrado lógico, deja de sumar a lo que se debe. 409 si tiene pagos. Queda en la Bitácora cómo estaba. Sin `Idempotency-Key`: repetirlo responde 404. Solo el propietario */
        delete: operations["deleteOpeningBalance"];
        options?: never;
        head?: never;
        /** Corregir un saldo inicial: monto, fecha o nota. El monto no puede quedar por debajo de lo ya pagado (422) y la fecha no puede ser futura. Queda en la Bitácora solo lo que cambió. Sin `Idempotency-Key`: repetirlo deja lo mismo. 404 si no es un saldo inicial de la organización. Solo el propietario */
        patch: operations["updateOpeningBalance"];
        trace?: never;
    };
    "/api/v1/purchases/{id}/still-owed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Todavía la debo: una compra recibida Sin datos de pago pasa a sumar su total a lo que se debe y desde ahí admite pagos con su fecha real y un plan. 409 si no está recibida o ya lleva sus pagos. Queda en la Bitácora. Sin `Idempotency-Key`. Solo el propietario */
        post: operations["markPurchaseStillOwed"];
        /** Ya no la debo: deshace Todavía la debo y la compra vuelve a Sin datos de pago, sin plan. 409 si no estaba marcada o si tiene pagos. Queda en la Bitácora. Solo el propietario */
        delete: operations["undoPurchaseStillOwed"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Subir la foto de un soporte: el recibo de un pago a proveedor, el pagaré o contrato de un préstamo o el recibo de un pago de préstamo (solo el propietario). Queda privada y sin uso hasta asociarla; con la misma subida se asocia a un pago (`POST /purchases/{id}/payments/{paymentId}/receipts`), a un préstamo (`POST /loans/{id}/receipts`) o a un pago de préstamo (`POST /loans/{id}/payments/{paymentId}/receipts`); si nadie la asocia, la limpieza de imágenes la borra a las 24 horas. Comparte el tope de subidas por hora con las fotos de productos (429) */
        post: operations["uploadPaymentReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** La foto de un soporte de pago. Solo un propietario de la organización con sesión; sin caché compartida. 404 si es de otra organización o si todos sus pagos, préstamos o pagos de préstamo están borrados */
        get: operations["getPaymentReceipt"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/payments/{paymentId}/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Asociar a un pago la foto ya subida. Si el pago es parte de un pago repartido, la foto queda en el pago de cada compra. Repetirla no la duplica: responde 200 con lo mismo. 3 soportes como máximo por pago (409), también con dos a la vez. 422 si la foto no se subió, no es de un soporte de esta organización o ya está en otro soporte; 404 si el pago fue borrado, no es de esa compra o es de otra organización. Queda en la Bitácora sin la foto ni su dirección. Sin Idempotency-Key. Solo el propietario */
        post: operations["attachPaymentReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/purchases/{id}/payments/{paymentId}/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Quitar una foto de un pago. En un pago repartido la quita solo de ese pago; en las otras compras se sigue viendo. Cuando ningún pago la tiene, se borra el archivo. El pago no cambia. Queda en la Bitácora sin la foto ni su dirección. 404 si el pago o la foto no están. Solo el propietario */
        delete: operations["removePaymentReceipt"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-payable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Total por pagar, lo vencido y lo que vence en los próximos 7 días. Solo el propietario */
        get: operations["getAccountsPayable"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-payable/suppliers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Proveedores con saldo por pagar: primero los que tienen algo vencido, luego por saldo. Solo el propietario */
        get: operations["listAccountsPayableSuppliers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/suppliers/{id}/accounts-payable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ficha de un proveedor con su saldo: lo que se le debe, sus otras compras y sus pagos. Solo el propietario */
        get: operations["getSupplierAccount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/suppliers/{id}/payment-allocation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Vista previa de un pago repartido: cómo se repartiría un monto entre las compras recibidas y los saldos iniciales que se le deben al proveedor. Primero la cuota sin pagar más vieja, de cualquier compra; lo que no tiene plan va al final, de la más vieja a la más nueva. No guarda nada. 422 si el monto pasa del saldo del proveedor o no se le debe nada. Solo el propietario */
        get: operations["previewSupplierPayment"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/suppliers/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un pago a un proveedor y repartirlo entre lo que se le debe: queda un pago en cada compra o saldo inicial, todos en una transacción y cada uno en la Bitácora; después cada pago se edita o se borra por separado. Bloquea por id las compras recibidas del proveedor y vuelve a calcular el reparto. 422 si el monto pasa del saldo del proveedor o no se le debe nada; si no, y el reparto no es el que se envió (por ejemplo, otro pago entró mientras tanto), responde 409 sin guardar nada y hay que pedir la vista previa otra vez. No pasa por la caja ni pide turno, aunque el proveedor esté desactivado. También 422 si el reparto no suma el monto, la fecha es futura o el medio de pago está inactivo o es de tipo crédito. Solo el propietario */
        post: operations["recordSplitSupplierPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Total por cobrar, lo vencido, lo de los próximos 7 días y una fila por cliente con saldo. El propietario ve todas las tiendas o una; el administrador, solo la suya. 404 si la tienda pedida no es del negocio */
        get: operations["getAccountsReceivable"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/written-off": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Los saldos perdidos vigentes (el filtro «Perdidos»): una fila por venta o saldo inicial con cliente, fecha, motivo, lo perdido y lo recuperado, y las tarjetas con sus sumas. Cualquier miembro: el propietario ve todas las tiendas o una; el administrador, solo la suya. `search` solo filtra las filas. 404 si la tienda pedida no es del negocio */
        get: operations["getWrittenOffReceivables"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/customers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** La cuenta de un cliente: lo que debe venta por venta (con su vencimiento, total, abonado y lo que falta) y sus abonos. El propietario ve todas las tiendas; el administrador, solo la suya: si el cliente no debe en ella, recibe todo en cero. 404 si el cliente no es del negocio */
        get: operations["getCustomerAccount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/without-customer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** La cuenta «Sin cliente»: las ventas viejas a crédito que no tienen cliente, cada una con su saldo y sus abonos. Pueden ser personas distintas, por eso cada venta se abona por separado. El administrador ve solo las de su tienda */
        get: operations["getWithoutCustomerAccount"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/customers/{id}/payment-allocation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Vista previa de un abono repartido: cómo se repartiría un monto entre las ventas y los saldos iniciales con saldo del cliente. Primero lo que vence antes; lo que no tiene vencimiento va al final y los empates van por fecha de la venta o del saldo inicial. No guarda nada. El administrador reparte solo entre lo de su tienda. 404 si el cliente no es del negocio */
        get: operations["previewCustomerPayment"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/customers/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Recibir un abono y repartirlo entre las ventas y los saldos iniciales con saldo del cliente: queda un abono en cada venta o saldo inicial, todos en el turno abierto propio, en una transacción y cada uno en la Bitácora; después cada abono se corrige o se borra por separado en su venta o su saldo inicial. Bloquea las ventas del cliente por id, después sus saldos iniciales por id y al final el turno, y vuelve a calcular el reparto. 409 sin turno abierto, con el turno en cierre o si el reparto ya no es el que se envió (otro abono entró mientras tanto): no guarda nada y hay que pedir la vista previa otra vez. 422 si el monto pasa de lo que debe el cliente en lo que ve quien cobra, si no debe nada, si el reparto no suma el monto o si el medio de pago está inactivo o es Crédito. «Sin cliente» no admite abono repartido. El administrador, solo en las ventas de su tienda */
        post: operations["recordSplitCustomerPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/opening-balances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Anotar un saldo inicial: lo que un cliente ya debía antes de usar POS, con tienda, monto, vencimiento (puede ser pasado) y nota. El cliente puede crearse en el mismo paso. No es una venta: no mueve el stock, no tiene turno ni vendedor y no entra en los reportes de ventas ni en la ganancia; sí suma en Cuentas por cobrar. 422 si el cliente o la tienda no son del negocio. Queda en la Bitácora. Solo el propietario */
        post: operations["createCustomerOpeningBalance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/opening-balances/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Un saldo inicial de un cliente, con lo abonado y lo que falta. El administrador ve solo los de su tienda; 404 si es de otra tienda o de otro negocio */
        get: operations["getCustomerOpeningBalance"];
        put?: never;
        post?: never;
        /** Borrar un saldo inicial de un cliente: borrado lógico, deja de sumar en Cuentas por cobrar. Queda en la Bitácora cómo estaba. Sin `Idempotency-Key`: repetirlo responde 404. 409 si ya tiene abonos. Solo el propietario */
        delete: operations["deleteCustomerOpeningBalance"];
        options?: never;
        head?: never;
        /** Corregir un saldo inicial de un cliente: cliente, tienda, monto, vencimiento o nota. Queda en la Bitácora solo lo que cambió. Sin `Idempotency-Key`: repetirlo deja lo mismo. 404 si no es del negocio; 409 si ya tiene abonos. Solo el propietario */
        patch: operations["updateCustomerOpeningBalance"];
        trace?: never;
    };
    "/api/v1/accounts-receivable/customers/{id}/collection-message": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El mensaje de cobro por WhatsApp de un cliente: el texto con las cifras que ve quien lo pide (el administrador, solo su tienda), el celular con indicativo 57, el enlace y las advertencias que no bloquean (horario de la Ley 2300 de 2023, domingo, festivo o un mensaje ya abierto hoy). Sin celular válido o sin saldo no hay mensaje (`unavailable`). 404 si el cliente no es del negocio. POS no envía nada */
        get: operations["getCollectionMessage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/customers/{id}/collection-message/opened": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar que se abrió WhatsApp con el mensaje de cobro de un cliente: guarda el día y quién, nunca el texto ni si se envió, y queda en la Bitácora. Sirve para advertir de un segundo mensaje el mismo día. Sin `Idempotency-Key`: repetirlo solo agrega otro registro del mismo día. 409 si no hay celular válido o saldo; 404 si el cliente no es del negocio */
        post: operations["recordCollectionMessageOpened"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/opening-balances/{id}/write-off": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Dar por perdido todo lo que falta de un saldo inicial, vencido o no, con su motivo. Deja de sumar en Cuentas por cobrar, lo vencido y el Aviso de vencimientos; no recibe abonos ni se edita mientras siga perdido. Bloquea el saldo inicial antes de leer sus abonos. Queda en la Bitácora. 409 si ya está pagado o perdido. Solo el propietario (403) */
        post: operations["writeOffCustomerOpeningBalance"];
        /** Deshacer el saldo inicial perdido: lo que falta vuelve a deber con su vencimiento de siempre y se puede volver a dar por perdido. Queda en la Bitácora. Sin `Idempotency-Key`. 409 si no está perdido. Solo el propietario (403) */
        delete: operations["undoCustomerOpeningBalanceWriteOff"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/opening-balances/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un abono a un saldo inicial en el turno abierto propio, como el de una venta a crédito: el efectivo cuenta en el arqueo y cualquier medio sale en el reporte de cierre y en Entradas y salidas de dinero, pero no en los reportes de ventas ni en la ganancia. Bloquea el saldo inicial y luego el turno. Desde el primer abono el saldo inicial ya no se edita ni se borra. 404 si no es del negocio o, para el administrador, de otra tienda; 409 sin turno abierto o con el turno en cierre; 422 si supera lo que falta o si el medio de pago está inactivo o es Crédito */
        post: operations["addCustomerOpeningBalancePayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/opening-balances/{id}/payments/{paymentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar un abono a un saldo inicial mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado */
        delete: operations["deleteCustomerOpeningBalancePayment"];
        options?: never;
        head?: never;
        /** Corregir un abono a un saldo inicial mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado; 422 si supera el saldo inicial */
        patch: operations["updateCustomerOpeningBalancePayment"];
        trace?: never;
    };
    "/api/v1/expenses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Gastos del más reciente al más antiguo por día del gasto, con filtros por fechas, categoría y tienda (none para los de todo el negocio), y el total de lo filtrado. 422 si la fecha inicial es posterior a la final. Solo el propietario */
        get: operations["listExpenses"];
        put?: never;
        /** Registrar un gasto. No pasa por la caja ni pide turno abierto; queda en la Auditoría. 422 con monto de cero o menos, fecha futura, medio de pago inactivo o de tipo crédito, categoría inactiva o tienda que no es de la organización. Solo el propietario */
        post: operations["recordExpense"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/expenses/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar un gasto: deja de verse y de contar en la lista y en los reportes, pero el registro queda en la base. Queda en la Auditoría. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Solo el propietario */
        delete: operations["deleteExpense"];
        options?: never;
        head?: never;
        /** Corregir un gasto: monto, fecha, categoría, medio de pago, tienda o nota. Las mismas reglas de registrar, pero conserva su categoría, medio o tienda si no los cambias aunque ya estén inactivos. Queda en la Auditoría con lo que cambió. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si fue borrado o es de otra organización. Solo el propietario */
        patch: operations["updateExpense"];
        trace?: never;
    };
    "/api/v1/expense-categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Categorías de gasto de la organización por nombre. Solo el propietario */
        get: operations["listExpenseCategories"];
        put?: never;
        /** Agregar una categoría de gasto. Sin Idempotency-Key: repetirla responde 409 por el nombre. Queda en la Auditoría. 409 si ya existe una con ese nombre, sin distinguir mayúsculas. Solo el propietario */
        post: operations["createExpenseCategory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/expense-categories/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar una categoría de gasto sin gastos (borrado lógico). 409 si tiene gastos: desactívala. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Queda en la Auditoría. Solo el propietario */
        delete: operations["deleteExpenseCategory"];
        options?: never;
        head?: never;
        /** Renombrar, desactivar o activar una categoría de gasto. Renombrar se refleja en los gastos viejos; desactivar la saca de las que se escogen al registrar, pero sus gastos siguen en la lista y en los reportes. Sin Idempotency-Key: repetirlo deja lo mismo. Queda en la Auditoría con lo que cambió. 409 si el nombre ya es de otra. Solo el propietario */
        patch: operations["updateExpenseCategory"];
        trace?: never;
    };
    "/api/v1/loans/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de préstamos: una hoja con los préstamos y otra con sus pagos, abonos y rebajas, con las mismas cifras de la pantalla, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportLoans"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de cuentas por cobrar: una fila por venta o saldo inicial con saldo y una fila Total, con las mismas cifras de la pantalla, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. El propietario descarga todas las tiendas o la que pida; el administrador, solo la suya, aunque pida otra */
        get: operations["exportAccountsReceivable"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-receivable/written-off/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de saldos perdidos: una fila por venta o saldo inicial perdido, con cliente, fecha, motivo, lo perdido y lo recuperado, y una fila Total, con las mismas cifras de la pantalla, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. El propietario descarga todas las tiendas o la que pida; el administrador, solo la suya, aunque pida otra */
        get: operations["exportWrittenOffReceivables"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Préstamos del negocio con el capital que se debe: primero los abiertos y después los pagados. Solo el propietario */
        get: operations["listLoans"];
        put?: never;
        /** Registrar un préstamo, con o sin entrada de dinero y con o sin plan de cuotas. No pasa por la caja ni pide turno; queda en la Bitácora. 422 con fecha futura, entrada anterior al préstamo, plata entregada mayor que el capital medio de pago inactivo o de tipo crédito, o un plan que devuelve menos que el capital, con más de 400 cuotas o con la primera antes del préstamo. Solo el propietario */
        post: operations["recordLoan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El mismo resumen de `GET /loans` sin la lista: capital que se debe, vencido, cuota de hoy y próximos 7 días. Es lo que muestra la tarjeta del Panel. Solo el propietario */
        get: operations["getLoansSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/lenders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Prestamistas que ya usó el negocio, para no escribir el mismo nombre de dos formas. Solo el propietario */
        get: operations["suggestLenders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Un préstamo con su capital pendiente y sus pagos. 404 si fue borrado o es de otra organización. Solo el propietario */
        get: operations["getLoan"];
        put?: never;
        post?: never;
        /** Borrar un préstamo sin pagos ni rebajas (borrado lógico): deja de verse, y el registro queda en la base y en la Bitácora. 409 si tiene pagos o rebajas. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Solo el propietario */
        delete: operations["deleteLoan"];
        options?: never;
        head?: never;
        /** Corregir un préstamo en cualquier momento: prestamista, capital, fecha, nota o entrada. Las mismas reglas de registrar, solo sobre lo que cambia. Queda en la Bitácora con lo que cambió. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si fue borrado o es de otra organización. Solo el propietario */
        patch: operations["updateLoan"];
        trace?: never;
    };
    "/api/v1/loans/{id}/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Definir o corregir el plan de cuotas de un préstamo, iguales o solo intereses (valor de los intereses, frecuencia, primera fecha y fecha final, que cobra también el capital). Lleva además, como dato, la tasa. Corregir cambia el plan vigente y conserva los pagos, que cubren las cuotas desde la más vieja. Queda en la Bitácora con el plan anterior y el nuevo. 422 si devuelve menos que el capital, con más de 400 cuotas, si el total no cuadra con las cuotas o con la primera antes del préstamo. Sin Idempotency-Key: repetirlo deja el mismo plan. Solo el propietario */
        post: operations["setLoanPlan"];
        /** Quitar el plan de cuotas de un préstamo: los pagos se conservan y el préstamo nunca sale vencido. Queda en la Bitácora; sin plan no cambia nada. Solo el propietario */
        delete: operations["removeLoanPlan"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un pago a un préstamo con cuánto fue de intereses y otros cobros; el resto baja el capital. Si el capital llega a cero, el préstamo queda pagado. No pasa por la caja ni pide turno; queda en la Bitácora. 422 si la parte de capital supera el capital pendiente (también con dos pagos a la vez), si los intereses superan el monto, con fecha futura o con medio inactivo o de tipo crédito. 409 si es Pagar todo (`payOff`) y el capital pendiente ya no es el que el pago deja en cero. 404 si el préstamo fue borrado o es de otra organización. Solo el propietario */
        post: operations["recordLoanPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/payments/{paymentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar un pago o un abono (borrado lógico): su capital vuelve a deberse y, si el préstamo estaba pagado, vuelve a estar pendiente. Un abono que reemplazó el plan lo devuelve si el plan nuevo no tiene pagos y el anterior alcanza para el capital; si no (`deleteNeedsPlan`), pide en el cuerpo el plan que queda (422 sin él) y corrige con él el plan vigente. Queda en la Bitácora. Sin Idempotency-Key: repetirlo responde 404. Solo el propietario */
        delete: operations["deleteLoanPayment"];
        options?: never;
        head?: never;
        /** Corregir un pago en cualquier momento: monto, intereses, fecha, medio o nota. Las reglas de registrar se aplican solo a lo que cambia; el préstamo vuelve a estar pendiente si el capital deja de estar en cero. Queda en la Bitácora con lo que cambió. Sin Idempotency-Key. 404 si el pago está borrado, es de otro préstamo o de otra organización. Solo el propietario */
        patch: operations["updateLoanPayment"];
        trace?: never;
    };
    "/api/v1/loans/{id}/prepayments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Abonar a capital: todo el monto baja el capital, cuenta como pago (sale en Entradas y salidas de dinero) y no cubre cuotas. Si el préstamo tiene plan, trae el plan que queda, que reemplaza las cuotas sin cubrir: los pagos anteriores quedan con el plan anterior. Si el capital llega a cero, no lleva plan y el préstamo queda pagado. No pasa por la caja ni pide turno; queda en la Bitácora con el plan anterior y el nuevo. 422 si supera el capital pendiente (también con dos a la vez), con fecha futura, medio inactivo o de tipo crédito, o si falta o sobra el plan. 404 si el préstamo fue borrado o es de otra organización. Solo el propietario */
        post: operations["recordLoanPrepayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/discounts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Anotar una rebaja del prestamista: baja el capital, pero no es un pago (no sale en Entradas y salidas de dinero) ni una ganancia. Con plan, trae el plan que queda, como el abono. Si el capital llega a cero, el préstamo queda pagado. Un préstamo con rebajas no se borra. Queda en la Bitácora. 422 sin motivo, si supera el capital pendiente, con fecha futura o si falta o sobra el plan. 404 si el préstamo fue borrado o es de otra organización. Solo el propietario */
        post: operations["recordLoanDiscount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/discounts/{discountId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar una rebaja (borrado lógico): su capital vuelve a deberse. Devuelve el plan anterior si el plan que empezó no tiene pagos y el anterior alcanza para el capital; si no (`deleteNeedsPlan`), pide en el cuerpo el plan que queda (422 sin él). Queda en la Bitácora. Sin Idempotency-Key: repetirlo responde 404. Solo el propietario */
        delete: operations["deleteLoanDiscount"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Asociar al préstamo la foto del pagaré o contrato ya subida con `POST /payment-receipts`. Repetirla no la duplica: responde 200 con lo mismo. 3 soportes como máximo (409), también con dos a la vez. 422 si la foto no se subió, no es de un soporte de esta organización o ya está en otro soporte; 404 si el préstamo fue borrado o es de otra organización. Queda en la Bitácora sin la foto ni su dirección. Sin Idempotency-Key. Solo el propietario */
        post: operations["attachLoanReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Quitar una foto del préstamo. Cuando ningún préstamo ni pago la tiene, se borra el archivo. El préstamo no cambia. Queda en la Bitácora sin la foto ni su dirección. 404 si el préstamo o la foto no están. Solo el propietario */
        delete: operations["removeLoanReceipt"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/payments/{paymentId}/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Asociar a un pago del préstamo la foto del recibo firmado ya subida con `POST /payment-receipts`. Repetirla no la duplica: responde 200 con lo mismo. 3 soportes como máximo por pago (409), también con dos a la vez. 422 si la foto no se subió, no es de un soporte de esta organización o ya está en otro soporte; 404 si el pago fue borrado, no es de ese préstamo o es de otra organización. El pago y el capital no cambian. Queda en la Bitácora sin la foto ni su dirección. Sin Idempotency-Key. Solo el propietario */
        post: operations["attachLoanPaymentReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/loans/{id}/payments/{paymentId}/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Quitar una foto de un pago del préstamo. Cuando ningún préstamo ni pago la tiene, se borra el archivo. El pago no cambia. Queda en la Bitácora sin la foto ni su dirección. 404 si el pago o la foto no están. Solo el propietario */
        delete: operations["removeLoanPaymentReceipt"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/business-config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Giro y configuración del negocio. Cualquier miembro lee el giro; las demás claves, solo el propietario */
        get: operations["getBusinessConfig"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/business-config/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Añadir una clave a la configuración. Solo el propietario; el giro (`business_type`) responde 403 */
        post: operations["createBusinessSetting"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/business-config/settings/{key}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Cambiar el valor de una clave. Solo el propietario; el giro (`business_type`) no se cambia (403) */
        patch: operations["updateBusinessSetting"];
        trace?: never;
    };
    "/api/v1/customers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Clientes de la organización, por nombre */
        get: operations["listCustomers"];
        put?: never;
        /** Crear un cliente, el propietario o el administrador (como en la web). Queda activo. 409 si otro cliente tiene ese documento o ese email */
        post: operations["createCustomer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/customers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Detalle de un cliente de la organización */
        get: operations["getCustomer"];
        put?: never;
        post?: never;
        /** Eliminar un cliente sin ventas; con ventas responde 422 y se desactiva en su lugar. Solo el propietario */
        delete: operations["deleteCustomer"];
        options?: never;
        head?: never;
        /** Editar, desactivar o reactivar un cliente. A un desactivado no se le vende. Sin Idempotency-Key: repetirlo deja lo mismo. Solo el propietario */
        patch: operations["updateCustomer"];
        trace?: never;
    };
    "/api/v1/customers/{id}/balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Saldo por cobrar de un cliente, con sus ventas a crédito (las vencidas marcadas) y sus abonos: el propietario ve las de todas las tiendas; el administrador, las de la suya */
        get: operations["getCustomerBalance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/customers/{id}/statistics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Estadísticas de compras de un cliente, como en la web. Solo el propietario */
        get: operations["getCustomerStatistics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/customers/{id}/purchases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Historial de compras de un cliente, de la más reciente a la más antigua. Solo el propietario */
        get: operations["listCustomerPurchases"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/customers/{id}/credit-warning": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El aviso al vender a crédito: lo que el cliente tiene vencido y lo que sigue perdido, con los saldos iniciales y de la misma cuenta de Cuentas por cobrar. Cualquier miembro; el administrador solo ve lo de su tienda. No bloquea nada. 404 si el cliente no es del negocio */
        get: operations["getCustomerCreditWarning"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/current": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El turno abierto o en cierre de quien pregunta */
        get: operations["getCurrentShift"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/unclosed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Turnos abiertos o en cierre de la organización, del más antiguo al más reciente: solo el propietario */
        get: operations["listUnclosedShifts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Cajas activas para abrir un turno, libres u ocupadas: las de su tienda para el administrador, todas para el propietario */
        get: operations["listShiftOptions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Historial de turnos, del más reciente al más antiguo: los suyos para el administrador, todos para el propietario */
        get: operations["listShifts"];
        put?: never;
        /** Abrir un turno en una caja libre con la base contada */
        post: operations["openShift"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/{id}/count": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Primer paso del cierre: registrar el conteo, que queda fijo, y ver el esperado y el descuadre */
        post: operations["countShift"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/{id}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Segundo paso del cierre: cerrar un turno en cierre con su nota; cancela sus ventas pendientes de aprobación */
        post: operations["closeShift"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/{id}/force-close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cierre forzado: el propietario cierra el turno de otra persona; cancela sus ventas pendientes de aprobación */
        post: operations["forceCloseShift"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/current/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Resumen del turno abierto de quien pregunta: ingresos, retiros y número de ventas */
        get: operations["getCurrentShiftSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/{id}/movements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un retiro o un ingreso en el turno propio. No se edita ni se borra: un error se corrige con el movimiento contrario */
        post: operations["recordShiftMovement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shifts/{id}/report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Reporte de cierre de un turno cerrado */
        get: operations["getShiftReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas de la más reciente a la más antigua: las de su tienda para el administrador, las de todas para el propietario */
        get: operations["listSales"];
        put?: never;
        /** Vender en el turno abierto propio, en su tienda: pagada con pagos que suman el total, o a crédito con cliente y vencimiento. 422 si a crédito falta el cliente o el vencimiento, o si el cliente está desactivado; 409 sin turno abierto, con el turno en cierre o sin stock (con `shortages`; el propietario la repite con `approveWithoutStock` para aprobarla); 403 si el administrador cambia el precio o envía `approveWithoutStock` */
        post: operations["createSale"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Una venta con sus productos, pagos y saldo por cobrar; 404 si no es de una tienda que pueda ver */
        get: operations["getSale"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Anular la venta completa: vuelve el stock y el efectivo de turnos abiertos deja de contar; el de turnos cerrados sale como devolución del turno abierto de quien anula. El propietario anula cualquiera; el administrador, solo las de su turno abierto (403). 409 si ya está anulada, si falta el turno para la devolución o si el turno de la venta o el de un cobro está en cierre */
        post: operations["cancelSale"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/{id}/write-off": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Dar por perdido todo lo que falta de una venta a crédito, vencida o no, con su motivo. No cambia el stock, los abonos, el turno ni el estado de la venta, y funciona aunque su turno esté cerrado: deja de sumar en Cuentas por cobrar, lo vencido y el Aviso de vencimientos, y no recibe abonos mientras siga perdido. Bloquea la venta antes de leer sus abonos. Queda en la Bitácora. 409 si está pagada, anulada o ya perdida. Solo el propietario (403) */
        post: operations["writeOffSale"];
        /** Deshacer el saldo perdido: lo que falta vuelve a deber con su vencimiento de siempre. La marca queda en el historial y la venta se puede volver a dar por perdido. Queda en la Bitácora. Sin `Idempotency-Key`. 409 si no está perdido. Solo el propietario (403) */
        delete: operations["undoSaleWriteOff"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/{id}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar un abono en el turno abierto propio. El administrador, solo en ventas de su tienda. 409 sin turno abierto o con el turno en cierre; 422 si supera el saldo por cobrar. Al completarlo, la venta queda pagada */
        post: operations["addSalePayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sales/{id}/payments/{paymentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Borrar un abono mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado */
        delete: operations["deleteSalePayment"];
        options?: never;
        head?: never;
        /** Corregir un abono mientras su turno siga abierto; el administrador, solo los de su propio turno (403). 409 con el turno en cierre o cerrado */
        patch: operations["updateSalePayment"];
        trace?: never;
    };
    "/api/v1/pending-sales": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas pendientes de aprobación, de la más reciente a la más antigua: las que pidió el administrador; todas las de la organización para el propietario */
        get: operations["listPendingSales"];
        put?: never;
        /** El administrador envía para aprobación una venta sin stock suficiente, en su turno abierto: no descuenta stock ni cobra nada hasta que el propietario la apruebe. 409 si el stock alcanza (se registra con `POST /sales`), sin turno abierto o con el turno en cierre; 403 para el propietario */
        post: operations["createPendingSale"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pending-sales/count": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Cuántas ventas de la organización esperan aprobación; solo el propietario */
        get: operations["countPendingSales"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pending-sales/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Una venta pendiente con sus productos, pagos propuestos y lo que falta; 404 si no es de quien pregunta (salvo el propietario) */
        get: operations["getPendingSale"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pending-sales/{id}/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Quien pidió la aprobación la retira mientras espera: queda cancelada y no registra nada. 403 si la retira otra persona (el propietario), 409 si ya no está pendiente */
        post: operations["withdrawPendingSale"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pending-sales/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** El propietario aprueba: la venta se registra completa, con sus pagos, en el turno de quien la pidió, y por cada producto que falte en ese momento se crea una Entrada automática por venta sin stock. 409 si ya no está pendiente, si ese turno está en cierre o cerrado, si quien la pidió está dado de baja, si un producto fue borrado o si el cliente está desactivado */
        post: operations["approvePendingSale"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pending-sales/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** El propietario rechaza: no se registra nada. 409 si ya no está pendiente */
        post: operations["rejectPendingSale"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assistant-connections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Mis asistentes conectados, de todas mis organizaciones; el más reciente primero */
        get: operations["listAssistantConnections"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assistant-connections/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Desconectar un asistente: su siguiente petición falla y tiene que conectarse de nuevo */
        delete: operations["disconnectAssistant"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Personas de la organización, por nombre, con su rol, tienda y estado. Solo el propietario */
        get: operations["listMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Una persona de la organización. Solo el propietario */
        get: operations["getMember"];
        put?: never;
        post?: never;
        /** Dar de baja a una persona: desactiva su vendedor, cierra sus sesiones y desconecta sus asistentes. 409 si tiene ventas, movimientos o un turno sin cerrar, o está en otra organización. Solo el propietario */
        delete: operations["removeMember"];
        options?: never;
        head?: never;
        /** Editar los datos de una persona, su rol o la tienda del administrador. Solo el propietario */
        patch: operations["updateMember"];
        trace?: never;
    };
    "/api/v1/users/{id}/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cambiar la contraseña de una persona; cierra todas sus sesiones y desconecta sus asistentes. Solo el propietario */
        post: operations["changeMemberPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Restaurar a una persona dada de baja y reactivar su vendedor. Sus asistentes se conectan de nuevo. Solo el propietario */
        post: operations["restoreMember"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/audit-logs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** La Bitácora: quién hizo qué sobre qué, de lo más reciente a lo más antiguo, en el orden en que se escribió. Filtros por acción, tema, persona, canal y días de Colombia, que funcionan juntos. Solo el propietario */
        get: operations["listAuditLogs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/audit-logs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El detalle de un registro de la Bitácora: el antes y el después de cada campo con los nombres de hoy, y el enlace a la venta, el producto o la compra afectada. 404 si no existe o es de otra organización. Solo el propietario */
        get: operations["getAuditLog"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/detailed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Reporte detallado de ventas: totales y una fila por día, semana, mes o año. Solo el propietario; el administrador recibe 403 */
        get: operations["getSalesReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-product": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas por producto: unidades, total, costo y utilidad. Solo el propietario; el administrador recibe 403 */
        get: operations["getSalesByProductReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-category": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas por categoría de producto. Solo el propietario; el administrador recibe 403 */
        get: operations["getSalesByCategoryReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-payment-method": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Lo cobrado por medio de pago, por el día del pago. Solo el propietario; el administrador recibe 403 */
        get: operations["getSalesByPaymentMethodReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-seller": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas por vendedor atribuido. Solo el propietario; el administrador recibe 403 */
        get: operations["getSalesBySellerReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/kpis": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas de hoy comparadas con las de ayer. Cualquier miembro; el administrador solo ve su tienda */
        get: operations["getDashboardKpis"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/sales-by-period": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ventas por hora, día o mes, para el gráfico. Cualquier miembro; el administrador solo ve su tienda */
        get: operations["getDashboardSalesByPeriod"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/top-products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Los productos que más vendieron. Cualquier miembro; el administrador solo ve su tienda */
        get: operations["getDashboardTopProducts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/cash-status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Lo cobrado un día por medio de pago. Cualquier miembro; el administrador solo ve su tienda */
        get: operations["getDashboardCashStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/stock-alerts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Alertas de stock, con los días que faltan para agotarse. Cualquier miembro; el administrador solo ve su tienda */
        get: operations["getDashboardStockAlerts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/financial/cash-flow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Entradas y salidas de dinero: entradas, salidas (gastos y pagos a proveedores) y neto por periodo y por medio de pago. Solo el propietario; el administrador recibe 403 */
        get: operations["getCashFlowReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/financial/profit-loss": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Pérdidas y ganancias: vendido, costo, gastos de operación y ganancia, en total y por periodo. Solo el propietario; el administrador recibe 403 */
        get: operations["getProfitLossReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/financial/profitability": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Rentabilidad por producto y por categoría. Solo el propietario; el administrador recibe 403 */
        get: operations["getProfitabilityReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/stock-status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Estado del stock: cada producto frente a su mínimo, con alertas. Solo el propietario; el administrador recibe 403 */
        get: operations["getStockStatusReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/valuation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Valorización: cuánto vale el stock al costo, por producto, categoría y marca. Solo el propietario; el administrador recibe 403 */
        get: operations["getInventoryValuationReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/rotation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Rotación: qué tan rápido se vende cada producto, con clasificación ABC. Solo el propietario; el administrador recibe 403 */
        get: operations["getInventoryRotationReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/movements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Movimientos de inventario del rango y sus totales por tipo. Solo el propietario; el administrador recibe 403 */
        get: operations["getStockMovementsReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Resumen de clientes: cuántos hay, cuántos compraron o son nuevos y cuánto compraron. Solo el propietario; el administrador recibe 403 */
        get: operations["getCustomerSummaryReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/top": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Mejores clientes: cuánto y cada cuánto compra cada uno. Solo el propietario; el administrador recibe 403 */
        get: operations["getTopCustomersReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/segments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Clientes por nivel de gasto: VIP, Premium, Regular y Ocasional. Solo el propietario; el administrador recibe 403 */
        get: operations["getCustomerSegmentsReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/retention": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Retención: clientes activos, inactivos, nuevos y recurrentes. Solo el propietario; el administrador recibe 403 */
        get: operations["getCustomerRetentionReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Clientes según hace cuánto compraron. Solo el propietario; el administrador recibe 403 */
        get: operations["getCustomerActivityReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/cohorts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Cohortes: cuántos clientes vuelven cada mes, sobre toda la historia (si se envían `from` o `to`, se ignoran). Solo el propietario; el administrador recibe 403 */
        get: operations["getCustomerCohortReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Registrar en la Bitácora la exportación a Excel de un reporte, con sus filtros (`report.exported`). El archivo se arma y se entrega solo si esta escritura responde 201: si falla, no hay archivo. 404 con una tienda que no es de la organización; 422 con un reporte sin Excel o un rango que falta, sobra o está al revés. Solo el propietario; el administrador recibe 403 */
        post: operations["recordReportExport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Invitaciones pendientes y vigentes de la organización, la más reciente primero. Solo el propietario */
        get: operations["listInvitations"];
        put?: never;
        /** Invitar por correo a un administrador de una tienda; reinvitar cancela la invitación pendiente anterior. No envía correos: comparte el enlace. Solo el propietario */
        post: operations["createInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations/{id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Ver a qué organización y tienda invita un enlace, sin sesión: el id secreto del enlace es la credencial. 404 si venció, se revocó o ya se usó */
        get: operations["previewInvitation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Cancelar una invitación pendiente: su enlace deja de servir. Solo el propietario */
        delete: operations["cancelInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/detailed/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de ventas detalladas, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportSalesDetailedReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-product/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de ventas por producto, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportSalesByProductReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-category/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de ventas por categoría, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportSalesByCategoryReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-payment-method/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de ventas por método de pago, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportSalesByPaymentMethodReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/sales/by-seller/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de ventas por vendedor, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportSalesBySellerReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/financial/cash-flow/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de entradas y salidas de dinero, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportCashFlowReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/financial/profit-loss/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de estado de resultados, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportProfitLossReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/financial/profitability/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de rentabilidad, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportProfitabilityReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/stock-status/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de estado del inventario, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportStockStatusReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/valuation/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de valorización del inventario, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportInventoryValuationReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/rotation/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de rotación del inventario, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportInventoryRotationReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/inventory/movements/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de movimientos de inventario, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportStockMovementsReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/top/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de mejores clientes, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportTopCustomersReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/segments/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de segmentos de clientes, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportCustomerSegmentsReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/customers/retention/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de retención de clientes, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportCustomerRetentionReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/accounts-payable/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** El Excel de cuentas por pagar: una fila por compra o saldo inicial con saldo, con las mismas cifras de la pantalla, armado en el servidor con las columnas y los encabezados de la web y los mismos filtros del reporte. Deja `report.exported` en la Bitácora en la misma operación: si el registro falla no hay archivo. Solo el propietario; el administrador recibe 403 */
        get: operations["exportAccountsPayable"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        InvalidField: {
            /** @description Ruta del campo, como `items.0.quantity` */
            field: string;
            message: string;
        };
        StockShortage: {
            productId: string;
            productName: string;
            /** @description Unidades que pide la venta */
            requested: number;
            /** @description Unidades disponibles */
            available: number;
        };
        Problem: {
            /** @description Identificador estable del error, como `urn:pos-agil:problem:forbidden` */
            type: string;
            title: string;
            status: number;
            /** @description Mensaje para mostrar a la persona */
            detail: string;
            /** @description Campos inválidos (solo en 422) */
            errors?: components["schemas"]["InvalidField"][];
            /** @description Lo que falta por producto (solo en el 409 de stock insuficiente) */
            shortages?: components["schemas"]["StockShortage"][];
        };
        PageInfo: {
            /** @description Cursor opaco de la página siguiente; `null` en la última */
            nextCursor: string | null;
        };
        SignInRequest: {
            email: string;
            password: string;
        };
        SignInResponse: {
            token: string;
            user: {
                id: string;
                name: string;
                email: string;
            };
        };
        SignOutResponse: {
            success: boolean;
        };
        AuthError: {
            message: string;
            code?: string;
        };
        AssistantConnection: {
            id: string;
            assistant: {
                /** @description El nombre que el asistente se da */
                name: string;
                /** @description Dominio que lo identifica, como `claude.ai` */
                domain: string;
            };
            organization: {
                id: string;
                name: string;
            };
            /**
             * @description `READ` Consultar (solo lee), `OPERATE` Operar (también registra)
             * @enum {string}
             */
            access: "READ" | "OPERATE";
            /** @description Cuándo se conectó (ISO 8601) */
            connectedAt: string;
            /** @description Última petición del asistente (ISO 8601); `null` si no ha hecho ninguna */
            lastUsedAt: string | null;
        };
        AssistantConnectionList: {
            data: components["schemas"]["AssistantConnection"][];
        };
        AssistantConnectionRemoved: {
            id: string;
        };
        AuditLogEntry: {
            id: string;
            /** @description Fecha y hora (ISO 8601) */
            createdAt: string;
            /** @description Identificador de la acción, como `sale.cancelled` */
            event: string | null;
            /** @description La acción en español, como «Venta anulada»; «Hizo un cambio» si el código no se conoce */
            eventLabel: string | null;
            /** @description Sobre qué: `SALES`, `CASH`, `INVENTORY`, `PURCHASES`, `EXPENSES`, `CATALOG`, `USERS` o `BUSINESS`. `null` si el código no se conoce */
            theme: ("SALES" | "CASH" | "INVENTORY" | "PURCHASES" | "EXPENSES" | "CATALOG" | "USERS" | "BUSINESS") | null;
            /** @description El tema en español, como «Ventas» o «Catálogo» */
            themeLabel: string | null;
            /** @description Los datos clave en una línea; vacía cuando la acción lo dice todo */
            description: string;
            /** @description Quién lo hizo; `null` si ya no existe */
            user: {
                id: string;
                name: string;
            } | null;
            /** @description Desde dónde: `WEB`, `APP` o `ASSISTANT` (un asistente). `null` en lo registrado antes de guardar el canal */
            channel: ("WEB" | "APP" | "ASSISTANT") | null;
            /** @description Solo con `channel` = `ASSISTANT` */
            assistant: {
                /** @description El nombre que el asistente se puso */
                name: string;
                /** @description Dominio de su `client_id`: de dónde viene de verdad */
                domain: string | null;
            } | null;
        };
        AuditLogDetail: {
            id: string;
            /** @description Fecha y hora (ISO 8601) */
            createdAt: string;
            /** @description Identificador de la acción, como `sale.cancelled` */
            event: string | null;
            /** @description La acción en español, como «Venta anulada»; «Hizo un cambio» si el código no se conoce */
            eventLabel: string | null;
            /** @description Sobre qué: `SALES`, `CASH`, `INVENTORY`, `PURCHASES`, `EXPENSES`, `CATALOG`, `USERS` o `BUSINESS`. `null` si el código no se conoce */
            theme: ("SALES" | "CASH" | "INVENTORY" | "PURCHASES" | "EXPENSES" | "CATALOG" | "USERS" | "BUSINESS") | null;
            /** @description El tema en español, como «Ventas» o «Catálogo» */
            themeLabel: string | null;
            /** @description Los datos clave en una línea; vacía cuando la acción lo dice todo */
            description: string;
            /** @description Quién lo hizo; `null` si ya no existe */
            user: {
                id: string;
                name: string;
            } | null;
            /** @description Desde dónde: `WEB`, `APP` o `ASSISTANT` (un asistente). `null` en lo registrado antes de guardar el canal */
            channel: ("WEB" | "APP" | "ASSISTANT") | null;
            /** @description Solo con `channel` = `ASSISTANT` */
            assistant: {
                /** @description El nombre que el asistente se puso */
                name: string;
                /** @description Dominio de su `client_id`: de dónde viene de verdad */
                domain: string | null;
            } | null;
            /** @description Cada campo que cambió con su antes y su después; de un alta o un borrado, todos sus datos. Los ids van como el nombre de hoy y un dato personal como «Dato personal» */
            changes: {
                /** @description El campo guardado, como `salePrice` */
                field: string;
                /** @description El campo en español, como «Precio de venta» */
                label: string;
                /** @description Cómo estaba, ya legible; `null` si el registro no lo tenía (un alta) */
                before: string | null;
                /** @description Cómo quedó, ya legible; `null` si ya no lo tiene (un borrado) */
                after: string | null;
            }[];
            /** @description La venta, el producto o la compra afectada; `null` si el registro no tiene una o ya no existe */
            link: {
                /** @enum {string} */
                type: "sale" | "product" | "purchase";
                id: string;
                /** @description El número de la venta o de la compra, el nombre del producto o, en un saldo inicial, el nombre del proveedor */
                label: string;
                /**
                 * @description Solo en un saldo inicial: `OPENING_BALANCE`; una compra no lo trae
                 * @constant
                 */
                kind?: "OPENING_BALANCE";
            } | null;
        };
        BusinessSetting: {
            key: string;
            value: string;
            type: string;
            description: string | null;
        };
        BusinessConfig: {
            /** @description Giro del negocio: `liquor_store` licorera, `shoe_store` zapatería. Se fija en el alta y no cambia */
            businessType: ("liquor_store" | "shoe_store") | null;
            /** @description Las claves de la configuración, por clave. Quien no es propietario solo recibe `business_type` */
            settings: components["schemas"]["BusinessSetting"][];
        };
        CreateBusinessSettingRequest: {
            /** @description `business_type` se rechaza */
            key: string;
            value: string;
            /** @description `STRING` si no se envía */
            type?: string;
            description?: string | null;
        };
        UpdateBusinessSettingRequest: {
            value: string;
        };
        PaymentMethod: {
            id: string;
            name: string;
            /** @enum {string} */
            type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
            isActive: boolean;
        };
        Seller: {
            id: string;
            name: string;
            isActive: boolean;
            /** @description Es el vendedor propio de una cuenta: se administra desde Usuarios */
            hasAccount: boolean;
        };
        Category: {
            id: string;
            name: string;
            description: string | null;
            isActive: boolean;
        };
        Brand: {
            id: string;
            name: string;
            description: string | null;
            isActive: boolean;
        };
        UnitMeasure: {
            id: string;
            name: string;
            abbreviation: string;
            isActive: boolean;
            /** @description Productos sin borrar que la usan; solo viene en la lista */
            productCount?: number;
        };
        CategoryRequest: {
            name: string;
            description?: string | null;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        UpdateCategoryRequest: {
            name?: string;
            description?: string | null;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        BrandRequest: {
            name: string;
            description?: string | null;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        UpdateBrandRequest: {
            name?: string;
            description?: string | null;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        PaymentMethodRequest: {
            name: string;
            /** @enum {string} */
            type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        UpdatePaymentMethodRequest: {
            name?: string;
            /** @enum {string} */
            type?: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        SellerRequest: {
            name: string;
        };
        UpdateSellerRequest: {
            name?: string;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        UnitMeasureRequest: {
            name: string;
            abbreviation: string;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        UpdateUnitMeasureRequest: {
            name?: string;
            abbreviation?: string;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        CategoryRemoved: {
            id: string;
        };
        BrandRemoved: {
            id: string;
        };
        PaymentMethodRemoved: {
            id: string;
        };
        SellerRemoved: {
            id: string;
        };
        UnitMeasureRemoved: {
            id: string;
        };
        Store: {
            id: string;
            name: string;
            address: string;
            city: string | null;
            department: string | null;
            phone: string | null;
            isActive: boolean;
            description: string | null;
            /** @description Prefijo de los números de venta; no cambia después de crear la tienda */
            saleNumberPrefix: string;
            /** @description Consecutivo de la última venta de la tienda */
            lastSaleNumber: number;
        };
        CashRegister: {
            id: string;
            name: string;
            storeId: string;
            storeName: string;
            isActive: boolean;
        };
        CreditWarning: {
            /** @description Lo que tiene vencido, ventas y saldos iniciales, sin lo perdido */
            overdue: number;
            /** @description Lo que sigue perdido: lo dado por perdido menos lo recuperado */
            lost: number;
            /** @description La tienda a la que se limitan las cifras (la del administrador); null si son de todas */
            store: {
                id: string;
                name: string;
            } | null;
        };
        CreateSaleRequest: {
            /**
             * Format: uuid
             * @description Vendedor activo a quien se atribuye la venta
             */
            sellerId: string;
            /** @description Cliente de la venta. Obligatorio a crédito; una venta pagada puede ir sin cliente */
            customerId?: string | null;
            /**
             * @description `PAID`: los pagos suman el total. `CREDIT`: exige `customerId` y `dueDate`; los pagos son el pago inicial
             * @enum {string}
             */
            status: "PAID" | "CREDIT";
            /**
             * Format: date-time
             * @description Fecha de una venta registrada tarde; sin ella, ahora. La app vende solo con la fecha de hoy
             */
            saleDate?: string;
            /** @description Vencimiento de la venta a crédito (AAAA-MM-DD) */
            dueDate?: string | null;
            notes?: string | null;
            items: {
                /** Format: uuid */
                productId: string;
                quantity: number;
                /** @description Solo el propietario cambia el precio; el administrador vende a precio de lista y otro precio es 403 */
                unitPrice?: number;
                /** @description Unidad de medida en que se vende la línea, si se quiere guardar */
                unitMeasureId?: string | null;
            }[];
            /** @default [] */
            payments: {
                /**
                 * Format: uuid
                 * @description Medio de pago activo; «Crédito» se rechaza
                 */
                paymentMethodId: string;
                amount: number;
                reference?: string | null;
            }[];
            /**
             * Format: uuid
             * @description Tienda donde se vende; debe ser la del turno abierto propio. Sin ella, la de ese turno. El administrador solo la suya (403)
             */
            storeId?: string;
            /** @description Solo el propietario: aprueba vender lo que falte. Se crea una Entrada automática por venta sin stock y la venta queda «Aprobada sin stock». Sin ella, un faltante es 409 con `shortages` */
            approveWithoutStock?: boolean;
        };
        ReceivableWriteOff: {
            /** @description Por qué se dio por perdido */
            reason: string;
            /** @description ISO 8601: cuándo se marcó */
            markedAt: string;
            /** @description Quién lo marcó: siempre un propietario */
            markedBy: {
                id: string;
                name: string;
            };
            /** @description Lo que se dio por perdido: lo que faltaba al marcarlo, con los abonos de antes de la marca como están hoy */
            lost: number;
            /** @description Lo que suman los abonos recibidos después de la marca */
            recovered: number;
            /** @description Lo que sigue perdido: lo perdido menos lo recuperado */
            stillLost: number;
        };
        WriteOffRequest: {
            /** @description Por qué no se va a cobrar; queda en la venta o el saldo inicial y en la Bitácora */
            reason: string;
        };
        SaleSummary: {
            id: string;
            /** @description Consecutivo de la tienda, como `A-000123` */
            saleNumber: string;
            /**
             * @description `PAID` pagada, `CREDIT` a crédito (con saldo por cobrar o ya saldada por abonos), `CANCELLED` anulada
             * @enum {string}
             */
            status: "PAID" | "CREDIT" | "CANCELLED";
            /** @description Vencida: a crédito, con saldo por cobrar y la fecha de vencimiento ya pasada */
            overdue: boolean;
            /** @description ISO 8601 */
            saleDate: string;
            /** @description AAAA-MM-DD; solo a crédito */
            dueDate: string | null;
            total: number;
            /** @description Saldo por cobrar: total menos pagos */
            balance: number;
            /** @description Aprobada sin stock: fue una venta pendiente que el propietario aprobó */
            approvedWithoutStock: boolean;
            store: {
                id: string;
                name: string;
            };
            seller: {
                id: string;
                name: string;
            };
            customer: {
                id: string;
                name: string;
            } | null;
            /** @description Quién la registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** @description Cuántas líneas de producto tiene */
            itemsCount: number;
            /** @description Saldo perdido vigente; `null` si no está perdido o si la venta está anulada. Una venta perdida no está vencida */
            writeOff: components["schemas"]["ReceivableWriteOff"] | null;
        };
        Sale: {
            id: string;
            /** @description Consecutivo de la tienda, como `A-000123` */
            saleNumber: string;
            /**
             * @description `PAID` pagada, `CREDIT` a crédito (con saldo por cobrar o ya saldada por abonos), `CANCELLED` anulada
             * @enum {string}
             */
            status: "PAID" | "CREDIT" | "CANCELLED";
            /** @description Vencida: a crédito, con saldo por cobrar y la fecha de vencimiento ya pasada */
            overdue: boolean;
            /** @description ISO 8601 */
            saleDate: string;
            /** @description AAAA-MM-DD; solo a crédito */
            dueDate: string | null;
            total: number;
            /** @description Saldo por cobrar: total menos pagos */
            balance: number;
            /** @description Aprobada sin stock: fue una venta pendiente que el propietario aprobó */
            approvedWithoutStock: boolean;
            store: {
                id: string;
                name: string;
            };
            seller: {
                id: string;
                name: string;
            };
            customer: {
                id: string;
                name: string;
                email: string | null;
                phone: string | null;
                document: string | null;
                documentType: string | null;
            } | null;
            /** @description Quién la registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** @description Cuántas líneas de producto tiene */
            itemsCount: number;
            /** @description Saldo perdido vigente; `null` si no está perdido o si la venta está anulada. Una venta perdida no está vencida */
            writeOff: components["schemas"]["ReceivableWriteOff"] | null;
            /** @description Suma de las líneas antes de ajustes */
            subtotal: number;
            notes: string | null;
            /** @description Lo que suman sus pagos */
            paid: number;
            shiftId: string;
            /** @description Efectivo cobrado en turnos ya cerrados: lo que saldría como devolución al anularla; 0 si está anulada */
            cashInClosedShifts: number;
            items: {
                id: string;
                productId: string;
                productName: string;
                quantity: number;
                unitPrice: number;
                subtotal: number;
                /** @description Lo que se muestra del producto, nunca su costo */
                product: {
                    image: string | null;
                    description: string | null;
                    unitMeasure: {
                        abbreviation: string;
                    } | null;
                    volume: number | null;
                    alcoholGrade: number | null;
                    size: string | null;
                    color: string | null;
                };
            }[];
            payments: {
                id: string;
                amount: number;
                reference: string | null;
                notes: string | null;
                /** @description ISO 8601 */
                paymentDate: string;
                /** @description Turno donde entró el dinero */
                shiftId: string;
                /**
                 * @description Estado de ese turno
                 * @enum {string}
                 */
                shiftStatus: "OPEN" | "CLOSING" | "CLOSED";
                /** @description Por qué quien pregunta no puede corregir ni borrar el abono, por su turno o su rol; `null` si puede. Una venta anulada no deja cambiar ninguno */
                lockReason: string | null;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                /** @description Entró después de dar el saldo por perdido: cuenta como recuperado */
                recovered: boolean;
            }[];
            /** @description ISO 8601 */
            createdAt: string;
        };
        CancelSaleRequest: {
            /** @description Por qué se anula; queda en las notas de la venta y en la auditoría */
            reason: string;
        };
        SalePage: {
            data: components["schemas"]["SaleSummary"][];
            pageInfo: components["schemas"]["PageInfo"];
            /** @description Con `status=OVERDUE`: lo que los clientes deben por todas las ventas vencidas que cumplen los filtros, de todas las páginas y dentro de lo que la persona puede ver; `null` con cualquier otro estado */
            overdue: {
                /** @description Lo que falta por cobrar: la suma del saldo de cada venta vencida */
                total: number;
                /** @description Cuántas ventas vencidas */
                salesCount: number;
                /** @description De cuántos clientes distintos, sin contar las ventas sin cliente */
                customersCount: number;
                /** @description Cuántas de esas ventas no tienen cliente */
                withoutCustomerCount: number;
            } | null;
        };
        Customer: {
            id: string;
            firstName: string;
            lastName: string;
            email: string | null;
            phone: string | null;
            /** @description Número del documento de identidad */
            document: string | null;
            /** @description Tipo del documento (CC, NIT…) */
            documentType: string | null;
            isActive: boolean;
        };
        CustomerDetail: {
            id: string;
            firstName: string;
            lastName: string;
            email: string | null;
            phone: string | null;
            /** @description Número del documento de identidad */
            document: string | null;
            /** @description Tipo del documento (CC, NIT…) */
            documentType: string | null;
            isActive: boolean;
            address: string | null;
            city: string | null;
            department: string | null;
            /** @description ISO 8601 */
            createdAt: string;
            /** @description ISO 8601 */
            updatedAt: string;
        };
        CustomerBalance: {
            /** @description Saldo por cobrar: la suma de los saldos de sus ventas a crédito */
            balance: number;
            /** @description Sus ventas a crédito con saldo, de la que vence primero a la última */
            sales: components["schemas"]["SaleSummary"][];
            /** @description Los últimos 50 abonos a sus ventas a crédito (también a las ya saldadas), del más reciente al más antiguo */
            payments: {
                id: string;
                amount: number;
                reference: string | null;
                /** @description ISO 8601 */
                paymentDate: string;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                sale: {
                    id: string;
                    saleNumber: string;
                };
            }[];
        };
        CustomerStatistics: {
            /** @description Cuántas ventas tiene, sin las anuladas */
            totalPurchases: number;
            /** @description Suma del total de esas ventas */
            totalSpent: number;
            /** @description Promedio por venta */
            averagePurchase: number;
            /** @description ISO 8601 */
            lastPurchaseDate: string | null;
            /** @description Los cinco productos que más unidades ha comprado */
            favoriteProducts: {
                productId: string;
                productName: string;
                totalQuantity: number;
                totalSpent: number;
            }[];
        };
        CustomerPurchase: {
            id: string;
            saleNumber: string;
            /**
             * @description `PAID` pagada, `CREDIT` a crédito (con saldo por cobrar o ya saldada por abonos), `CANCELLED` anulada
             * @enum {string}
             */
            status: "PAID" | "CREDIT" | "CANCELLED";
            /** @description A crédito y con el vencimiento pasado */
            overdue: boolean;
            /** @description ISO 8601 */
            saleDate: string;
            total: number;
        };
        CreateCustomerRequest: {
            firstName: string;
            lastName: string;
            /** @description Opcional; vacío o `null` lo borra */
            email?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            phone?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            address?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            city?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            department?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            document?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            documentType?: string | null;
        };
        UpdateCustomerRequest: {
            firstName?: string;
            lastName?: string;
            /** @description Opcional; vacío o `null` lo borra */
            email?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            phone?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            address?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            city?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            department?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            document?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            documentType?: string | null;
            /** @description `false` lo desactiva, `true` lo reactiva */
            isActive?: boolean;
        };
        CustomerRemoved: {
            id: string;
        };
        DashboardDayIndicators: {
            /** @description Total vendido, en pesos colombianos (COP) */
            revenue: number;
            /** @description Número de ventas (las anuladas no cuentan; las a crédito sí) */
            salesCount: number;
            /** @description Venta promedio, en pesos colombianos (COP) */
            averageTicket: number;
        };
        DashboardKpis: {
            /**
             * Format: date
             * @description Hoy (AAAA-MM-DD, hora de Colombia)
             */
            date: string;
            today: components["schemas"]["DashboardDayIndicators"];
            yesterday: components["schemas"]["DashboardDayIndicators"];
            /** @description Hoy contra ayer. Si ayer fue 0 y hoy no, 100 */
            change: {
                /** @description Cambio del total vendido, en porcentaje con dos decimales */
                revenue: number;
                /** @description Cambio del número de ventas, en porcentaje con dos decimales */
                salesCount: number;
                /** @description Cambio de la venta promedio, en porcentaje con dos decimales */
                averageTicket: number;
            };
        };
        DashboardSalesByPeriod: {
            /** @description Del más antiguo al más reciente, también los periodos sin ventas */
            data: {
                /** @description `AAAA-MM-DD HH:00` con `day`, `AAAA-MM-DD` con `week` y `month`, `AAAA-MM-01` con `year` (hora de Colombia) */
                period: string;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                salesCount: number;
                /** @description Venta promedio, en pesos colombianos (COP) */
                averageTicket: number;
            }[];
        };
        DashboardTopProducts: {
            /** @description Del que más vendió al que menos */
            data: {
                productId: string;
                productName: string;
                /** @description URL de la foto */
                productImage: string | null;
                /** @description Unidades vendidas */
                quantitySold: number;
                /** @description Total vendido del producto, en pesos colombianos (COP) */
                totalRevenue: number;
                /** @description Ventas en las que está */
                numberOfSales: number;
                /** @description Parte de todo lo vendido en el periodo, en porcentaje con dos decimales */
                percentageOfTotal: number;
                categoryName: string | null;
                brandName: string | null;
                /** @description Unidades que quedan */
                currentStock: number;
            }[];
        };
        DashboardCashStatus: {
            /**
             * Format: date
             * @description El día consultado (hora de Colombia)
             */
            date: string;
            /** @description Del que más cobró al que menos. El medio Crédito no sale: es deuda, no dinero */
            data: {
                paymentMethodId: string;
                paymentMethodName: string;
                /** @enum {string} */
                paymentType: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                /** @description Lo cobrado, en pesos colombianos (COP) */
                totalAmount: number;
                /** @description Pagos recibidos con el medio, abonos incluidos */
                transactionCount: number;
                /** @description Parte de todo lo cobrado ese día, en porcentaje con dos decimales */
                percentageOfTotal: number;
                /** @description Pago promedio, en pesos colombianos (COP) */
                averageTransactionAmount: number;
            }[];
        };
        DashboardStockAlerts: {
            /** @description Lo más grave primero (y luego lo que tiene menos unidades). Como mucho 50 */
            data: {
                productId: string;
                productName: string;
                /** @description URL de la foto */
                productImage: string | null;
                /** @description Unidades que quedan */
                currentStock: number;
                /** @description Stock mínimo */
                minStock: number;
                /** @description `currentStock - minStock`: cero o negativo */
                stockDifference: number;
                /** @description Stock sobre el mínimo (0 si el mínimo es 0), en porcentaje con dos decimales */
                percentageRemaining: number;
                /**
                 * @description `critical`: agotado o bajo el 20 % del mínimo; `warning`: bajo el 50 %; `info`: el resto
                 * @enum {string}
                 */
                severity: "critical" | "warning" | "info";
                /** @description Unidades vendidas por día en los últimos 30 días, hoy incluido */
                dailySalesAverage: number;
                /** @description Días que faltan para agotarse a ese ritmo; `null` si no se vendió */
                daysUntilStockout: number | null;
                categoryName: string | null;
                brandName: string | null;
                sku: string | null;
                barcode: string | null;
            }[];
        };
        ExpenseCategory: {
            id: string;
            name: string;
            isActive: boolean;
        };
        Expense: {
            id: string;
            /**
             * Format: date
             * @description Día del gasto en Colombia (AAAA-MM-DD)
             */
            expenseDate: string;
            /** @description Monto en COP */
            amount: number;
            category: {
                id: string;
                name: string;
            };
            paymentMethod: {
                id: string;
                name: string;
                /** @enum {string} */
                type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
            };
            /** @description Tienda que carga con el gasto; `null` si es de todo el negocio */
            store: {
                id: string;
                name: string;
            } | null;
            notes: string | null;
            /** @description Quién lo registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
        };
        ExpensePage: {
            data: components["schemas"]["Expense"][];
            pageInfo: components["schemas"]["PageInfo"];
            /** @description Totales de lo filtrado, no solo de esta página */
            summary: {
                /** @description Cuántos gastos cumplen los filtros, en todas las páginas */
                count: number;
                /** @description Suma de sus montos en COP */
                total: number;
            };
        };
        RecordExpenseRequest: {
            /**
             * Format: date
             * @description Día del gasto (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro
             */
            expenseDate?: string;
            /**
             * Format: uuid
             * @description Categoría de gasto activa de la organización
             */
            categoryId: string;
            /** @description Monto en COP */
            amount: number;
            /**
             * Format: uuid
             * @description Medio de pago activo de la organización; nunca uno de tipo `CREDIT`
             */
            paymentMethodId: string;
            /** @description Tienda de la organización que carga con el gasto; sin ella, todo el negocio */
            storeId?: string | null;
            notes?: string | null;
        };
        UpdateExpenseRequest: {
            /**
             * Format: date
             * @description Día del gasto (AAAA-MM-DD, hora de Colombia); no puede ser futuro
             */
            expenseDate?: string;
            /**
             * Format: uuid
             * @description Categoría de gasto activa; un gasto conserva la suya aunque se desactive
             */
            categoryId?: string;
            /** @description Monto en COP */
            amount?: number;
            /**
             * Format: uuid
             * @description Medio de pago activo; nunca uno de tipo `CREDIT`
             */
            paymentMethodId?: string;
            /** @description Tienda de la organización; `null` lo pasa a todo el negocio */
            storeId?: string | null;
            notes?: string | null;
        };
        ExpenseRemoved: {
            id: string;
        };
        ExpenseCategoryRequest: {
            /** @description Nombre único en la organización, sin distinguir mayúsculas */
            name: string;
        };
        UpdateExpenseCategoryRequest: {
            /** @description Nombre nuevo; también sale en los gastos viejos */
            name?: string;
            /** @description `false` la saca de las que se escogen al registrar (sus gastos siguen) y `true` la reactiva */
            isActive?: boolean;
        };
        ExpenseCategoryRemoved: {
            id: string;
        };
        PaymentPlan: {
            /**
             * @description `ONCE` una sola vez, `WEEKLY` semanal, `BIWEEKLY` quincenal (15 días), `MONTHLY` mensual (conserva el día; si el mes no lo tiene, el último)
             * @enum {string}
             */
            frequency: "ONCE" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
            /** @description Valor de cada cuota; la última es lo que reste. `null` si es una sola vez */
            installmentAmount: number | null;
            /**
             * Format: date
             * @description Día de la primera cuota (AAAA-MM-DD); puede ser pasado. Los pagos con fecha anterior bajan lo que reparten las cuotas; los de ese día en adelante cubren cuotas, primero la más vieja
             */
            firstDate: string;
        };
        PaymentPlanInstallment: {
            number: number;
            /**
             * Format: date
             * @description Día en que vence (AAAA-MM-DD, Colombia)
             */
            dueDate: string;
            /** @description Valor de la cuota */
            amount: number;
            /** @description Lo que falta por cubrir de esta cuota */
            pending: number;
            /**
             * @description `PAID` cubierta, `OVERDUE` vencida (su día ya terminó y le falta algo), `UPCOMING` por venir
             * @enum {string}
             */
            status: "PAID" | "OVERDUE" | "UPCOMING";
        };
        PaymentReceipt: {
            id: string;
            /** @description URL absoluta de la foto en la API: solo la abre un propietario de la organización con sesión */
            url: string;
            /**
             * Format: date-time
             * @description Cuándo se agregó a este pago
             */
            createdAt: string;
        };
        SupplierPayment: {
            id: string;
            /**
             * Format: date
             * @description Día del pago en Colombia (AAAA-MM-DD)
             */
            paymentDate: string;
            /** @description Monto en COP */
            amount: number;
            paymentMethod: {
                id: string;
                name: string;
                /** @enum {string} */
                type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
            };
            notes: string | null;
            /** @description Quién lo registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
            /** @description Sus soportes, hasta 3, del primero que se agregó al último */
            receipts: components["schemas"]["PaymentReceipt"][];
        };
        PurchaseSupplier: {
            id: string;
            name: string;
        };
        PurchaseSupplierDetail: {
            id: string;
            name: string;
            contactName: string | null;
            taxId: string | null;
            email: string | null;
        };
        PurchaseItem: {
            id: string;
            productId: string;
            productName: string;
            quantity: number;
            /** @description Costo unitario de la compra */
            unitCost: number;
            subtotal: number;
        };
        SupplierDiscount: {
            id: string;
            /**
             * Format: date
             * @description Día en que se registró la rebaja en Colombia (AAAA-MM-DD)
             */
            discountDate: string;
            /** @description Monto en COP */
            amount: number;
            /** @description Por qué el proveedor la hizo */
            reason: string;
            /** @description Quién la registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
        };
        Purchase: {
            id: string;
            /** @description `COMP-AAAAMMDD-0001` (un saldo inicial, `SALDO-AAAAMMDD-0001`), por día de Colombia */
            purchaseNumber: string;
            /**
             * @description `PENDING` pendiente, `RECEIVED` recibida, `CANCELLED` cancelada
             * @enum {string}
             */
            status: "PENDING" | "RECEIVED" | "CANCELLED";
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            /** @description Compra recibida antes de Cuentas por pagar que el propietario marcó con Todavía la debo; se puede deshacer mientras no tenga pagos */
            stillOwed: boolean;
            /** @description Día del saldo inicial (AAAA-MM-DD, Colombia); `null` en una compra */
            balanceDate: string | null;
            /** @description Suma de los subtotales, calculada por el servidor */
            total: number;
            /** Format: date-time */
            purchaseDate: string;
            receivedDate: string | null;
            /** @description Al cancelarla, termina con `CANCELADO: <motivo>` */
            notes: string | null;
            supplier: components["schemas"]["PurchaseSupplierDetail"];
            items: components["schemas"]["PurchaseItem"][];
            /** @description Suma de sus pagos, anticipos incluidos */
            paid: number;
            /** @description Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos */
            discounted: number;
            /** @description Saldo por pagar: el total menos lo pagado y lo rebajado si está recibida y con datos de pago; si no, 0 */
            balance: number;
            /** @description `PAID` pagada, `OWING` con saldo por pagar, `NO_PAYMENT_DATA` sin datos de pago (recibida antes de registrar pagos en POS: no suma a lo que se debe ni admite pagos); `null` si está pendiente o cancelada, porque todavía no debe nada */
            paymentStatus: ("PAID" | "OWING" | "NO_PAYMENT_DATA") | null;
            /** @description Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia. Sin plan, siempre 0 */
            overdue: number;
            /** @description El plan de pagos, o `null` si se paga cuando se pueda */
            plan: components["schemas"]["PaymentPlan"] | null;
            /** @description Las cuotas: el plan cubre el saldo que había al definirlo y los pagos posteriores cubren la más vieja primero */
            installments: components["schemas"]["PaymentPlanInstallment"][];
            /** @description La próxima cuota por venir, o `null` */
            nextInstallment: {
                /** Format: date */
                dueDate: string;
                /** @description Lo que falta de esa cuota */
                amount: number;
            } | null;
            /** @description Sus pagos, del más antiguo al más reciente por fecha */
            payments: components["schemas"]["SupplierPayment"][];
            /** @description Sus rebajas, de la más antigua a la más reciente */
            discounts: components["schemas"]["SupplierDiscount"][];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        PurchaseSummary: {
            id: string;
            purchaseNumber: string;
            /**
             * @description `PENDING` pendiente, `RECEIVED` recibida, `CANCELLED` cancelada
             * @enum {string}
             */
            status: "PENDING" | "RECEIVED" | "CANCELLED";
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            /** @description Compra recibida antes de Cuentas por pagar que el propietario marcó con Todavía la debo; se puede deshacer mientras no tenga pagos */
            stillOwed: boolean;
            /** @description Día del saldo inicial (AAAA-MM-DD, Colombia); `null` en una compra */
            balanceDate: string | null;
            total: number;
            /** Format: date-time */
            purchaseDate: string;
            receivedDate: string | null;
            supplier: components["schemas"]["PurchaseSupplier"];
            /** @description Cuántos productos tiene */
            itemCount: number;
            /** @description Suma de sus pagos, anticipos incluidos */
            paid: number;
            /** @description Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos */
            discounted: number;
            /** @description Saldo por pagar: el total menos lo pagado y lo rebajado si está recibida y con datos de pago; si no, 0 */
            balance: number;
            /** @description `PAID` pagada, `OWING` con saldo por pagar, `NO_PAYMENT_DATA` sin datos de pago (recibida antes de registrar pagos en POS: no suma a lo que se debe ni admite pagos); `null` si está pendiente o cancelada, porque todavía no debe nada */
            paymentStatus: ("PAID" | "OWING" | "NO_PAYMENT_DATA") | null;
            /** @description Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia. Sin plan, siempre 0 */
            overdue: number;
            /** Format: date-time */
            createdAt: string;
        };
        PurchaseBelowCostProduct: {
            id: string;
            name: string;
            /** @description Costo promedio antes de esta recepción */
            previousCost: number;
            /** @description Costo promedio después de esta recepción */
            costPrice: number;
            salePrice: number;
            /** @description Costo promedio menos precio de venta */
            lossPerUnit: number;
            /** @description Ya tenía Precio bajo el costo antes de esta recepción */
            alreadyBelowCost: boolean;
        };
        ReceivedPurchase: {
            id: string;
            /** @description `COMP-AAAAMMDD-0001` (un saldo inicial, `SALDO-AAAAMMDD-0001`), por día de Colombia */
            purchaseNumber: string;
            /**
             * @description `PENDING` pendiente, `RECEIVED` recibida, `CANCELLED` cancelada
             * @enum {string}
             */
            status: "PENDING" | "RECEIVED" | "CANCELLED";
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            /** @description Compra recibida antes de Cuentas por pagar que el propietario marcó con Todavía la debo; se puede deshacer mientras no tenga pagos */
            stillOwed: boolean;
            /** @description Día del saldo inicial (AAAA-MM-DD, Colombia); `null` en una compra */
            balanceDate: string | null;
            /** @description Suma de los subtotales, calculada por el servidor */
            total: number;
            /** Format: date-time */
            purchaseDate: string;
            receivedDate: string | null;
            /** @description Al cancelarla, termina con `CANCELADO: <motivo>` */
            notes: string | null;
            supplier: components["schemas"]["PurchaseSupplierDetail"];
            items: components["schemas"]["PurchaseItem"][];
            /** @description Suma de sus pagos, anticipos incluidos */
            paid: number;
            /** @description Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos */
            discounted: number;
            /** @description Saldo por pagar: el total menos lo pagado y lo rebajado si está recibida y con datos de pago; si no, 0 */
            balance: number;
            /** @description `PAID` pagada, `OWING` con saldo por pagar, `NO_PAYMENT_DATA` sin datos de pago (recibida antes de registrar pagos en POS: no suma a lo que se debe ni admite pagos); `null` si está pendiente o cancelada, porque todavía no debe nada */
            paymentStatus: ("PAID" | "OWING" | "NO_PAYMENT_DATA") | null;
            /** @description Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia. Sin plan, siempre 0 */
            overdue: number;
            /** @description El plan de pagos, o `null` si se paga cuando se pueda */
            plan: components["schemas"]["PaymentPlan"] | null;
            /** @description Las cuotas: el plan cubre el saldo que había al definirlo y los pagos posteriores cubren la más vieja primero */
            installments: components["schemas"]["PaymentPlanInstallment"][];
            /** @description La próxima cuota por venir, o `null` */
            nextInstallment: {
                /** Format: date */
                dueDate: string;
                /** @description Lo que falta de esa cuota */
                amount: number;
            } | null;
            /** @description Sus pagos, del más antiguo al más reciente por fecha */
            payments: components["schemas"]["SupplierPayment"][];
            /** @description Sus rebajas, de la más antigua a la más reciente */
            discounts: components["schemas"]["SupplierDiscount"][];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description Productos de esta compra con Precio bajo el costo después de recibirla, el que más pierde primero */
            belowCost: components["schemas"]["PurchaseBelowCostProduct"][];
        };
        CreatePurchaseRequest: {
            /**
             * Format: uuid
             * @description Proveedor de la organización
             */
            supplierId: string;
            /**
             * Format: date-time
             * @description Fecha de la compra; sin ella, ahora
             */
            purchaseDate?: string;
            notes?: string | null;
            items: {
                /**
                 * Format: uuid
                 * @description Producto activo de la organización
                 */
                productId: string;
                quantity: number;
                /** @description Costo unitario */
                unitCost: number;
            }[];
        };
        CancelPurchaseRequest: {
            /** @description Por qué se cancela; queda en las notas de la compra */
            reason: string;
        };
        RecordSupplierPaymentRequest: {
            /**
             * Format: date
             * @description Día del pago (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro
             */
            paymentDate?: string;
            /** @description Monto en COP; no puede pasar del saldo por pagar, ni del total menos los anticipos si está pendiente */
            amount: number;
            /**
             * Format: uuid
             * @description Medio de pago activo de la organización; nunca uno de tipo `CREDIT`
             */
            paymentMethodId: string;
            notes?: string | null;
        };
        UpdateSupplierPaymentRequest: {
            /**
             * Format: date
             * @description Día del pago (AAAA-MM-DD, hora de Colombia); no puede ser futuro
             */
            paymentDate?: string;
            /** @description Monto en COP; no puede dejar la compra pagada de más */
            amount?: number;
            /**
             * Format: uuid
             * @description Medio de pago activo; nunca uno de tipo `CREDIT`. El pago conserva el suyo aunque ya esté inactivo
             */
            paymentMethodId?: string;
            notes?: string | null;
        };
        SupplierPaymentResult: {
            payment: components["schemas"]["SupplierPayment"];
            /** @description La compra con lo pagado y el saldo nuevos */
            purchase: components["schemas"]["Purchase"];
        };
        RecordSupplierDiscountRequest: {
            /** @description Monto en COP; no puede pasar del saldo por pagar */
            amount: number;
            /** @description Por qué el proveedor hizo la rebaja, por ejemplo `2 pares dañados` */
            reason: string;
        };
        UpdateSupplierDiscountRequest: {
            /** @description Monto en COP; no puede pasar del saldo por pagar más la propia rebaja */
            amount?: number;
            reason?: string;
        };
        SupplierDiscountResult: {
            discount: components["schemas"]["SupplierDiscount"];
            /** @description La compra con lo rebajado y el saldo nuevos */
            purchase: components["schemas"]["Purchase"];
        };
        SetPaymentPlanRequest: {
            /**
             * @description `ONCE` una sola vez, `WEEKLY` semanal, `BIWEEKLY` quincenal (15 días), `MONTHLY` mensual (conserva el día; si el mes no lo tiene, el último)
             * @enum {string}
             */
            frequency: "ONCE" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
            /** @description Valor de cada cuota en COP; obligatorio salvo en `ONCE`, que lo ignora. Como mucho 120 cuotas */
            installmentAmount?: number | null;
            /**
             * Format: date
             * @description Día de la primera cuota (AAAA-MM-DD, Colombia); puede ser pasado
             */
            firstDate: string;
        };
        ReceivePurchaseRequest: {
            /** @description Pago que se registra al recibir, sin caja ni turno. Sin él, la compra queda debiendo lo que falta */
            payment?: {
                /**
                 * Format: uuid
                 * @description Medio de pago activo de la organización; nunca uno de tipo `CREDIT`
                 */
                paymentMethodId: string;
                /** @description Monto en COP, con fecha de hoy; no puede pasar de lo que falta por pagar (el total menos los anticipos). Sin él, se paga todo lo que falta: «Pagada completa» */
                amount?: number;
            };
            /** @description Plan de pagos que cubre lo que queda después del pago. Sin él, la compra queda sin plan */
            plan?: components["schemas"]["SetPaymentPlanRequest"];
        };
        CreateOpeningBalanceRequest: {
            /**
             * Format: uuid
             * @description Proveedor de la organización, también uno desactivado
             */
            supplierId: string;
            /** @description Lo que se le debía en esa fecha, en COP */
            amount: number;
            /**
             * Format: date
             * @description Día de la factura o de la deuda (AAAA-MM-DD, Colombia); no puede ser futuro
             */
            date: string;
            notes?: string | null;
            /** @description Plan de pagos opcional; se define en la misma transacción */
            plan?: components["schemas"]["SetPaymentPlanRequest"];
        };
        UpdateOpeningBalanceRequest: {
            /** @description Monto nuevo; no puede quedar por debajo de lo ya pagado */
            amount?: number;
            /**
             * Format: date
             * @description Día nuevo (AAAA-MM-DD, Colombia); no puede ser futuro
             */
            date?: string;
            notes?: string | null;
        };
        OpeningBalanceRemoved: {
            id: string;
        };
        LoanPlanRequest: {
            /**
             * @description Tipo de plan; sin él, `EQUAL`. En `INTEREST_ONLY` no se envían `installments` ni `total`: las cuotas salen de la frecuencia, la primera fecha y la fecha final
             * @enum {string}
             */
            kind?: "EQUAL" | "INTEREST_ONLY";
            /**
             * @description `DAILY` todos los días del calendario, con domingos y festivos; `WEEKLY` cada 7 días; `BIWEEKLY` cada 15 días; `MONTHLY` el mismo día de cada mes (o el último si el mes es más corto)
             * @enum {string}
             */
            frequency: "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
            /** @description Número de cuotas, de 1 a 400; obligatorio en `EQUAL` */
            installments?: number;
            /** @description Valor de cada cuota en COP, con capital e intereses; en `INTEREST_ONLY`, el valor de los intereses de cada cuota. Es lo que vale: la tasa solo ayuda a calcularlo */
            installmentAmount: number;
            /**
             * Format: date
             * @description Día de la primera cuota (AAAA-MM-DD); puede ser futuro, nunca antes del préstamo
             */
            firstDate: string;
            /**
             * Format: date
             * @description Solo en `INTEREST_ONLY` y obligatoria: el día de la última cuota, que cobra también todo el capital. Las cuotas de intereses siguen la frecuencia desde la primera fecha; no puede ser antes de ella
             */
            finalDate?: string;
            /** @description Total a devolver en COP; sin él, número de cuotas × valor, salvo que difiera del capital más los intereses de la tasa en menos de un peso por cuota: entonces es ese, y la última cuota absorbe el redondeo. La última cuota es lo que reste: más de cero y menos que el valor de la cuota más un peso por cuota. Nunca menor que el capital ni mayor que $ 9.999.999.999,99 */
            total?: number;
            /** @description Tasa mensual simple en %, solo como dato: con ella se propone la cuota (capital × tasa × días / 30 + capital / cuotas). POS no la compara con el límite legal */
            monthlyRate?: number | null;
        };
        Loan: {
            id: string;
            /** @description Quién prestó */
            lender: string;
            /** @description Capital prestado en COP, sin intereses; sin entrada, el que se debía al anotarlo */
            principal: number;
            /**
             * Format: date
             * @description Día del préstamo en Colombia (AAAA-MM-DD)
             */
            loanDate: string;
            notes: string | null;
            /** @description La entrada de dinero; `null` si la plata no pasó por el negocio o el préstamo es anterior a POS */
            disbursement: {
                /**
                 * Format: date
                 * @description Día en que entró la plata (AAAA-MM-DD, Colombia)
                 */
                date: string;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                /** @description Plata que entregaron, en COP */
                amount: number;
                /** @description Lo descontado al desembolsar: el capital menos lo entregado. Cuenta como otros cobros */
                deducted: number;
            } | null;
            /** @description Parte de capital de los pagos y abonos */
            capitalPaid: number;
            /** @description Suma de los intereses y otros cobros de los pagos */
            interestPaid: number;
            /** @description Suma de las rebajas del prestamista */
            discounted: number;
            /** @description Capital pendiente: el capital menos el capital pagado y las rebajas. Se calcula, no se guarda */
            outstanding: number;
            /** @description Capital sobre el que se arma un plan: el prestado menos lo que bajaron los pagos, abonos y rebajas anteriores al último abono o rebaja */
            planCapital: number;
            /**
             * @description `PAID` cuando el capital pendiente llega a cero
             * @enum {string}
             */
            status: "OPEN" | "PAID";
            /** @description Solo se borra sin pagos ni rebajas; un pago que fue todo de intereses también cuenta */
            canDelete: boolean;
            /** @description Plan de cuotas; `null` sin plan: nunca sale vencido */
            plan: {
                /**
                 * @description `EQUAL` cuotas iguales; `INTEREST_ONLY` cada cuota es solo de intereses y la última cobra también todo el capital
                 * @enum {string}
                 */
                kind: "EQUAL" | "INTEREST_ONLY";
                /**
                 * @description `DAILY` todos los días del calendario, con domingos y festivos; `WEEKLY` cada 7 días; `BIWEEKLY` cada 15 días; `MONTHLY` el mismo día de cada mes (o el último si el mes es más corto)
                 * @enum {string}
                 */
                frequency: "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
                /** @description Número de cuotas; en solo intereses, las que salen hasta la fecha final */
                installments: number;
                /** @description Valor de cada cuota en COP */
                installmentAmount: number;
                /** @description Total a devolver, con intereses; en solo intereses, el capital más los intereses de todas las cuotas */
                total: number;
                /**
                 * Format: date
                 * @description Día de la primera cuota
                 */
                firstDate: string;
                /** @description Día en que se paga también el capital; `null` en cuotas iguales */
                finalDate: string | null;
                /** @description Tasa mensual en %, solo como dato */
                monthlyRate: number | null;
                /** @description Intereses del plan: el total menos el capital */
                interest: number;
                /** @description Capital que POS propone por cuota; en solo intereses, cero */
                installmentCapital: number;
                /** @description Intereses que POS propone por cuota: los del plan repartidos por igual, redondeados al peso; en solo intereses, el valor de la cuota */
                installmentInterest: number;
                /** @description Valor de la última cuota: lo que reste del total */
                lastInstallment: number;
                /**
                 * Format: date
                 * @description Día de la última cuota
                 */
                lastDate: string;
                /** @description Capital que cubre el plan: el prestado, o el que quedaba cuando un abono o una rebaja lo reemplazó */
                capital: number;
                /** @description Lo que suman los pagos de este plan (no los abonos ni los pagos de un plan anterior): cubre las cuotas, primero la más vieja */
                paid: number;
                /** @description Intereses y otros cobros de los pagos de este plan */
                interestPaid: number;
                /** @description Lo que falta con intereses: lo que queda sin cubrir de las cuotas */
                remaining: number;
                /** @description Lo vencido: lo que falta de las cuotas cuyo día ya terminó en Colombia */
                overdue: number;
                /** @description La cuota sin cubrir más vieja, aunque esté vencida; `null` si terminaron las cuotas o el préstamo está pagado */
                nextInstallment: {
                    number: number;
                    /** Format: date */
                    dueDate: string;
                    /** @description Lo que le falta */
                    pending: number;
                } | null;
                /** @description La próxima cuota que no está vencida (la de hoy cuenta): la que muestra la lista. Como en Cuentas por pagar, lo vencido va aparte; `null` si no hay más cuotas por venir */
                nextDue: {
                    number: number;
                    /** Format: date */
                    dueDate: string;
                    /** @description Lo que le falta */
                    pending: number;
                } | null;
            } | null;
            /** @description Quién lo registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
        };
        LoanPayment: {
            id: string;
            /**
             * @description `PAYMENT` pago que cubre cuotas; `PREPAYMENT` abono a capital: todo va a capital y no cubre cuotas
             * @enum {string}
             */
            kind: "PAYMENT" | "PREPAYMENT";
            /** @description Solo en un abono: borrarlo pide el plan que queda, porque el plan que empezó ya tiene pagos, hubo otro abono o rebaja después o el plan anterior ya no alcanza para el capital que vuelve a deberse. Si es `false`, borrarlo devuelve el plan anterior */
            deleteNeedsPlan: boolean;
            /** @description Solo en un abono hecho sin plan: borrarlo quita el plan que se definió después */
            deleteRemovesPlan: boolean;
            /**
             * Format: date
             * @description Día del pago en Colombia (AAAA-MM-DD)
             */
            paymentDate: string;
            /** @description Lo que se pagó en total, en COP */
            amount: number;
            /** @description Intereses y otros cobros (mora, seguro) dentro del pago; nunca más que el monto */
            interest: number;
            /** @description Lo que bajó el capital: el monto menos los intereses */
            capital: number;
            paymentMethod: {
                id: string;
                name: string;
                /** @enum {string} */
                type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
            };
            notes: string | null;
            /** @description Sus soportes, hasta 3, del primero que se agregó al último */
            receipts: components["schemas"]["PaymentReceipt"][];
            /** @description Quién lo registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
        };
        LoanDiscount: {
            id: string;
            /**
             * Format: date
             * @description Día de la rebaja en Colombia (AAAA-MM-DD)
             */
            discountDate: string;
            /** @description Lo que perdonó el prestamista, en COP: baja el capital */
            amount: number;
            /** @description Por qué la perdonó */
            reason: string;
            /** @description Borrarla pide el plan que queda, porque el plan que empezó ya tiene pagos, hubo otro abono o rebaja después o el plan anterior ya no alcanza para el capital que vuelve a deberse. Si es `false`, borrarla devuelve el plan anterior */
            deleteNeedsPlan: boolean;
            /** @description Solo en una rebaja hecha sin plan: borrarla quita el plan que se definió después */
            deleteRemovesPlan: boolean;
            /** @description Quién la registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
        };
        LoanDetail: {
            id: string;
            /** @description Quién prestó */
            lender: string;
            /** @description Capital prestado en COP, sin intereses; sin entrada, el que se debía al anotarlo */
            principal: number;
            /**
             * Format: date
             * @description Día del préstamo en Colombia (AAAA-MM-DD)
             */
            loanDate: string;
            notes: string | null;
            /** @description La entrada de dinero; `null` si la plata no pasó por el negocio o el préstamo es anterior a POS */
            disbursement: {
                /**
                 * Format: date
                 * @description Día en que entró la plata (AAAA-MM-DD, Colombia)
                 */
                date: string;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                /** @description Plata que entregaron, en COP */
                amount: number;
                /** @description Lo descontado al desembolsar: el capital menos lo entregado. Cuenta como otros cobros */
                deducted: number;
            } | null;
            /** @description Parte de capital de los pagos y abonos */
            capitalPaid: number;
            /** @description Suma de los intereses y otros cobros de los pagos */
            interestPaid: number;
            /** @description Suma de las rebajas del prestamista */
            discounted: number;
            /** @description Capital pendiente: el capital menos el capital pagado y las rebajas. Se calcula, no se guarda */
            outstanding: number;
            /** @description Capital sobre el que se arma un plan: el prestado menos lo que bajaron los pagos, abonos y rebajas anteriores al último abono o rebaja */
            planCapital: number;
            /**
             * @description `PAID` cuando el capital pendiente llega a cero
             * @enum {string}
             */
            status: "OPEN" | "PAID";
            /** @description Solo se borra sin pagos ni rebajas; un pago que fue todo de intereses también cuenta */
            canDelete: boolean;
            /** @description Plan de cuotas; `null` sin plan: nunca sale vencido */
            plan: {
                /**
                 * @description `EQUAL` cuotas iguales; `INTEREST_ONLY` cada cuota es solo de intereses y la última cobra también todo el capital
                 * @enum {string}
                 */
                kind: "EQUAL" | "INTEREST_ONLY";
                /**
                 * @description `DAILY` todos los días del calendario, con domingos y festivos; `WEEKLY` cada 7 días; `BIWEEKLY` cada 15 días; `MONTHLY` el mismo día de cada mes (o el último si el mes es más corto)
                 * @enum {string}
                 */
                frequency: "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
                /** @description Número de cuotas; en solo intereses, las que salen hasta la fecha final */
                installments: number;
                /** @description Valor de cada cuota en COP */
                installmentAmount: number;
                /** @description Total a devolver, con intereses; en solo intereses, el capital más los intereses de todas las cuotas */
                total: number;
                /**
                 * Format: date
                 * @description Día de la primera cuota
                 */
                firstDate: string;
                /** @description Día en que se paga también el capital; `null` en cuotas iguales */
                finalDate: string | null;
                /** @description Tasa mensual en %, solo como dato */
                monthlyRate: number | null;
                /** @description Intereses del plan: el total menos el capital */
                interest: number;
                /** @description Capital que POS propone por cuota; en solo intereses, cero */
                installmentCapital: number;
                /** @description Intereses que POS propone por cuota: los del plan repartidos por igual, redondeados al peso; en solo intereses, el valor de la cuota */
                installmentInterest: number;
                /** @description Valor de la última cuota: lo que reste del total */
                lastInstallment: number;
                /**
                 * Format: date
                 * @description Día de la última cuota
                 */
                lastDate: string;
                /** @description Capital que cubre el plan: el prestado, o el que quedaba cuando un abono o una rebaja lo reemplazó */
                capital: number;
                /** @description Lo que suman los pagos de este plan (no los abonos ni los pagos de un plan anterior): cubre las cuotas, primero la más vieja */
                paid: number;
                /** @description Intereses y otros cobros de los pagos de este plan */
                interestPaid: number;
                /** @description Lo que falta con intereses: lo que queda sin cubrir de las cuotas */
                remaining: number;
                /** @description Lo vencido: lo que falta de las cuotas cuyo día ya terminó en Colombia */
                overdue: number;
                /** @description La cuota sin cubrir más vieja, aunque esté vencida; `null` si terminaron las cuotas o el préstamo está pagado */
                nextInstallment: {
                    number: number;
                    /** Format: date */
                    dueDate: string;
                    /** @description Lo que le falta */
                    pending: number;
                } | null;
                /** @description La próxima cuota que no está vencida (la de hoy cuenta): la que muestra la lista. Como en Cuentas por pagar, lo vencido va aparte; `null` si no hay más cuotas por venir */
                nextDue: {
                    number: number;
                    /** Format: date */
                    dueDate: string;
                    /** @description Lo que le falta */
                    pending: number;
                } | null;
            } | null;
            /** @description Quién lo registró */
            createdBy: {
                id: string;
                name: string;
            };
            /** Format: date-time */
            createdAt: string;
            /** @description Los soportes del préstamo (pagaré o contrato), hasta 3, del primero que se agregó al último */
            receipts: components["schemas"]["PaymentReceipt"][];
            /** @description Los pagos y abonos, del más reciente al más viejo */
            payments: components["schemas"]["LoanPayment"][];
            /** @description Las rebajas, de la más reciente a la más vieja */
            discounts: components["schemas"]["LoanDiscount"][];
            /** @description Las cuotas del plan, de la primera a la última; vacío sin plan. Con el préstamo pagado, solo las cubiertas */
            installments: {
                number: number;
                /**
                 * Format: date
                 * @description Día de la cuota
                 */
                dueDate: string;
                /** @description Valor de la cuota */
                amount: number;
                /** @description Capital que POS propone para la cuota */
                capital: number;
                /** @description Intereses que POS propone para la cuota */
                interest: number;
                /** @description Lo que le falta */
                pending: number;
                /** @description Solo en solo intereses: lo que falta de sus intereses. Las cuotas de intereses se cubren solo con la parte de intereses de los pagos y la última, además, con el capital pagado */
                pendingInterest?: number;
                /**
                 * @description `PAID` cubierta, `OVERDUE` su día terminó sin cubrirla, `UPCOMING` por venir (incluye la de hoy)
                 * @enum {string}
                 */
                status: "PAID" | "OVERDUE" | "UPCOMING";
            }[];
        };
        LoanPaymentResult: {
            payment: components["schemas"]["LoanPayment"];
            loan: components["schemas"]["Loan"];
        };
        LoanPaymentRemoved: {
            loan: components["schemas"]["Loan"];
        };
        RecordLoanPaymentRequest: {
            /** @description Lo que se paga en total, en COP. La parte de capital (monto menos intereses) no puede superar el capital pendiente */
            amount: number;
            /** @description Intereses y otros cobros dentro del pago (mora, seguro); sin él, 0. Puede ser todo el pago, pero no más. Para Pagar todo, el monto es el capital pendiente más estos intereses */
            interest?: number;
            /**
             * Format: date
             * @description Día del pago (AAAA-MM-DD, hora de Colombia); sin él, hoy. Puede ser pasado, nunca futuro
             */
            paymentDate?: string;
            /**
             * Format: uuid
             * @description Medio de pago activo de la organización; nunca uno de tipo `CREDIT`
             */
            paymentMethodId: string;
            notes?: string | null;
            /** @description Pagar todo: el pago debe dejar el capital en cero. Si el capital pendiente cambió y ya no lo deja en cero, 409 sin guardar nada */
            payOff?: boolean;
        };
        UpdateLoanPaymentRequest: {
            /** @description Monto en COP */
            amount?: number;
            /** @description Intereses y otros cobros; nunca más que el monto */
            interest?: number;
            /**
             * Format: date
             * @description Día del pago (AAAA-MM-DD, hora de Colombia); no puede ser futuro
             */
            paymentDate?: string;
            /**
             * Format: uuid
             * @description Medio de pago; conserva el anterior aunque ya esté inactivo si no lo cambias
             */
            paymentMethodId?: string;
            notes?: string | null;
        };
        RecordLoanPrepaymentRequest: {
            /** @description Lo que se abona, en COP: todo va a capital. No puede superar el capital pendiente */
            amount: number;
            /**
             * Format: date
             * @description Día del abono (AAAA-MM-DD, hora de Colombia); sin él, hoy. Nunca futuro
             */
            paymentDate?: string;
            /**
             * Format: uuid
             * @description Medio de pago activo de la organización; nunca uno de tipo `CREDIT`
             */
            paymentMethodId: string;
            notes?: string | null;
            /** @description El plan que queda: reemplaza las cuotas sin cubrir y valida contra el capital que queda. Obligatorio si el préstamo tiene plan; prohibido si el abono deja el capital en cero */
            plan?: components["schemas"]["LoanPlanRequest"] | null;
        };
        RecordLoanDiscountRequest: {
            /** @description Lo que perdonó el prestamista, en COP. No puede superar el capital pendiente */
            amount: number;
            /**
             * Format: date
             * @description Día de la rebaja (AAAA-MM-DD, hora de Colombia); sin él, hoy. Nunca futuro
             */
            discountDate?: string;
            /** @description Por qué la perdonó */
            reason: string;
            /** @description El plan que queda, como en el abono: obligatorio si el préstamo tiene plan; prohibido si la rebaja deja el capital en cero */
            plan?: components["schemas"]["LoanPlanRequest"] | null;
        };
        UndoLoanAdjustmentRequest: {
            /** @description El plan que queda; solo si `deleteNeedsPlan` es `true`. Corrige el plan vigente y conserva sus pagos */
            plan?: components["schemas"]["LoanPlanRequest"] | null;
        };
        LoanDiscountResult: {
            discount: components["schemas"]["LoanDiscount"];
            loan: components["schemas"]["Loan"];
        };
        LoansSummary: {
            /** @description Capital que se debe: la suma del capital pendiente de los préstamos abiertos */
            outstanding: number;
            /** @description Cuántos préstamos tienen capital pendiente */
            open: number;
            /** @description Cuántos ya están pagados */
            paid: number;
            /** @description Cuántos préstamos abiertos tienen plan de cuotas; sin ninguno el Panel no muestra la tarjeta */
            withPlan: number;
            /** @description Lo vencido, con la misma definición de Cuentas por pagar */
            overdue: {
                /** @description Lo que falta de las cuotas cuyo día ya terminó, en COP. Sin plan nada sale vencido */
                amount: number;
                /** @description Cuántas cuotas */
                count: number;
                /** @description Una línea por préstamo, la de más plata primero */
                lines: {
                    loanId: string;
                    lender: string;
                    /**
                     * @description `DAILY` todos los días del calendario, con domingos y festivos; `WEEKLY` cada 7 días; `BIWEEKLY` cada 15 días; `MONTHLY` el mismo día de cada mes (o el último si el mes es más corto)
                     * @enum {string}
                     */
                    frequency: "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
                    /** @description Cuántas cuotas suman la línea */
                    count: number;
                    /** @description Lo que falta de esas cuotas, en COP */
                    amount: number;
                    /** @description Lo que falta de cada una cuando todas son iguales; `null` si difieren (por ejemplo, una pagada a medias) */
                    installmentAmount: number | null;
                    /**
                     * Format: date
                     * @description Día de la primera cuota de la línea
                     */
                    firstDate: string;
                    /**
                     * Format: date
                     * @description Día de la última cuota de la línea
                     */
                    lastDate: string;
                }[];
            };
            /** @description La cuota de hoy (Colombia); ya está dentro de los próximos 7 días */
            today: {
                /** @description Lo que falta de las cuotas de hoy */
                amount: number;
                count: number;
            };
            /** @description Los próximos 7 días, con la misma ventana de Cuentas por pagar */
            upcoming: {
                /**
                 * Format: date
                 * @description Hoy en Colombia
                 */
                from: string;
                /**
                 * Format: date
                 * @description Siete días después, incluido
                 */
                to: string;
                /** @description Lo que falta de las cuotas de `from` a `to`, ambos incluidos, sin lo vencido */
                amount: number;
                count: number;
                /** @description Una línea por préstamo: las cuotas diarias se agrupan con cuántas son y cuánto suman */
                lines: {
                    loanId: string;
                    lender: string;
                    /**
                     * @description `DAILY` todos los días del calendario, con domingos y festivos; `WEEKLY` cada 7 días; `BIWEEKLY` cada 15 días; `MONTHLY` el mismo día de cada mes (o el último si el mes es más corto)
                     * @enum {string}
                     */
                    frequency: "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
                    /** @description Cuántas cuotas suman la línea */
                    count: number;
                    /** @description Lo que falta de esas cuotas, en COP */
                    amount: number;
                    /** @description Lo que falta de cada una cuando todas son iguales; `null` si difieren (por ejemplo, una pagada a medias) */
                    installmentAmount: number | null;
                    /**
                     * Format: date
                     * @description Día de la primera cuota de la línea
                     */
                    firstDate: string;
                    /**
                     * Format: date
                     * @description Día de la última cuota de la línea
                     */
                    lastDate: string;
                }[];
            };
        };
        LoanList: {
            summary: components["schemas"]["LoansSummary"];
            /** @description Primero los abiertos con algo vencido (el que más debe vencido primero), luego los demás abiertos y al final los pagados; en cada grupo, del más reciente al más antiguo */
            data: components["schemas"]["Loan"][];
        };
        RecordLoanRequest: {
            /** @description Quién prestó; usa el mismo nombre que ya sugiere `GET /loans/lenders` */
            lender: string;
            /** @description Capital prestado en COP, sin intereses; sin entrada, el capital que se debe hoy */
            principal: number;
            /**
             * Format: date
             * @description Día del préstamo (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro
             */
            loanDate?: string;
            notes?: string | null;
            /** @description Si la plata entró al negocio; `null` o sin él, no hay entrada de dinero */
            disbursement?: {
                /**
                 * Format: date
                 * @description Día en que entró la plata (AAAA-MM-DD, hora de Colombia); no puede ser futuro ni anterior al préstamo
                 */
                date: string;
                /**
                 * Format: uuid
                 * @description Medio de pago activo de la organización por donde entró; nunca uno de tipo `CREDIT`
                 */
                paymentMethodId: string;
                /** @description Plata que entregaron, en COP; sin ella, todo el capital. No puede superar el capital: lo que falte son otros cobros */
                amount?: number;
            } | null;
            /** @description Plan de cuotas, iguales o solo intereses; `null` o sin él, sin plan */
            plan?: components["schemas"]["LoanPlanRequest"] | null;
        };
        UpdateLoanRequest: {
            /** @description Quién prestó */
            lender?: string;
            /** @description Capital en COP; no puede quedar por debajo de la plata entregada ni de lo ya pagado y rebajado */
            principal?: number;
            /**
             * Format: date
             * @description Día del préstamo (AAAA-MM-DD, hora de Colombia); no puede ser futuro
             */
            loanDate?: string;
            notes?: string | null;
            /** @description La entrada completa, que reemplaza la anterior; `null` la quita. Conserva su medio de pago aunque ya esté inactivo si no lo cambias */
            disbursement?: {
                /**
                 * Format: date
                 * @description Día en que entró la plata (AAAA-MM-DD, hora de Colombia); no puede ser futuro ni anterior al préstamo
                 */
                date: string;
                /**
                 * Format: uuid
                 * @description Medio de pago activo de la organización por donde entró; nunca uno de tipo `CREDIT`
                 */
                paymentMethodId: string;
                /** @description Plata que entregaron, en COP; sin ella, todo el capital. No puede superar el capital: lo que falte son otros cobros */
                amount?: number;
            } | null;
        };
        LenderSuggestions: {
            data: {
                /** @description Nombre como se escribió */
                name: string;
                /** @description Cuántos préstamos tiene con ese nombre */
                loans: number;
            }[];
        };
        LoanRemoved: {
            id: string;
        };
        LoanReceipts: {
            /** @description Los soportes que quedan, del primero al último */
            receipts: components["schemas"]["PaymentReceipt"][];
        };
        AttachLoanReceipt: {
            /** @description La clave que devolvió `POST /payment-receipts` */
            key: string;
        };
        Health: {
            /** @constant */
            status: "ok";
        };
        Ready: {
            /** @constant */
            status: "ready";
        };
        Unavailable: {
            /** @constant */
            status: "unavailable";
        };
        ImageUpload: {
            /** @description Clave de la imagen: `<organización>/products/<uuid>.webp`, generada por el servidor */
            key: string;
            /** @description URL absoluta y pública con que la API sirve la imagen */
            url: string;
        };
        Invitation: {
            /** @description Secreto del enlace de invitación, `/invitacion/{id}` en la web: compártelo solo con la persona invitada */
            id: string;
            email: string;
            /**
             * @description Siempre administrador
             * @constant
             */
            role: "ADMIN";
            /** @description Tienda que operará; `null` en invitaciones antiguas */
            store: {
                id: string;
                name: string;
            } | null;
            /** @description Hasta cuándo se puede aceptar (ISO 8601) */
            expiresAt: string;
            /** @description Enlace de invitación en la web, el que se comparte con la persona invitada */
            url: string;
        };
        InvitationPreview: {
            id: string;
            /** @description Correo con el que hay que entrar para aceptar */
            email: string;
            organizationName: string;
            /** @description Tienda que operará; `null` si ya no está disponible */
            storeName: string | null;
        };
        InvitationList: {
            data: components["schemas"]["Invitation"][];
        };
        CreateInvitationRequest: {
            /** Format: email */
            email: string;
            /**
             * Format: uuid
             * @description Tienda activa de la organización que operará
             */
            storeId: string;
        };
        EmailConfirmation: {
            /** @description El correo de la cuenta, al que va la confirmación */
            email: string;
            /** @description El correo está confirmado */
            verified: boolean;
            /** @description POS ya envió al menos una confirmación a este correo */
            sent: boolean;
            /** @description POS puede enviar correos: sin llave de Resend es `false` y no se muestra nada */
            available: boolean;
            /** @description Falta confirmar el correo: hay envío de correos, ya salió una confirmación, no se ha abierto el enlace y la dirección no está frenada */
            needsConfirmation: boolean;
            /** @description POS dejó de escribir a este correo: `BOUNCE` si rebotó de forma permanente, `COMPLAINT` si se marcó un aviso como spam, `SUPPRESSED` si Resend no lo envió porque la dirección está en su lista de supresión. Se quita al pedir una confirmación nueva (POST) y, al confirmarla, vuelven los avisos */
            stoppedBy: ("BOUNCE" | "COMPLAINT" | "SUPPRESSED") | null;
        };
        Me: {
            user: {
                id: string;
                name: string;
                email: string;
            };
            organization: {
                id: string;
                name: string;
            };
            /**
             * @description OWNER: propietario. ADMIN: administrador de una tienda
             * @enum {string}
             */
            role: "OWNER" | "ADMIN";
            /** @description Tienda asignada; `null` si no tiene */
            store: {
                id: string;
                name: string;
            } | null;
            /** @description Lo que la web y la app muestran según el servidor */
            features: {
                /** @description Si puede adjuntar soportes a los pagos a proveedor: solo el propietario, y solo con el almacenamiento de imágenes configurado */
                paymentReceipts: boolean;
            };
        };
        MeAccess: {
            /** @constant */
            state: "member";
            /** @enum {string} */
            role: "OWNER" | "ADMIN";
        } | {
            /** @constant */
            state: "onboarding";
        } | {
            /** @constant */
            state: "blocked";
            /** @enum {string} */
            reason: "organizacion-desactivada" | "membresia-suspendida";
        };
        NoticePreferences: {
            /** @description El propietario quiere el aviso de vencimientos por correo en este negocio. Viene encendido */
            dueNoticeEnabled: boolean;
            /** @description El correo de la cuenta, al que llega el aviso */
            email: string;
            /** @description POS puede enviar correos: sin llave de Resend es `false` y la web y la app no muestran la sección */
            available: boolean;
        };
        UpdateNoticePreferencesRequest: {
            dueNoticeEnabled: boolean;
        };
        EmailEvent: {
            /** @description Tipo de evento de Resend: `email.bounced` o `email.complained` frenan la dirección; los demás se ignoran */
            type: string;
            /** @description Cuándo ocurrió, ISO 8601 */
            created_at?: string;
            data?: {
                /** @description Las direcciones del correo */
                to?: string[];
                /** @description Etiquetas del correo: solo cuentan los de POS (`app: pos`) */
                tags?: unknown;
                /** @description Solo un rebote `Permanent` frena la dirección */
                bounce?: {
                    type?: string;
                };
            };
        };
        ApplyNoticeUnsubscribeRequest: {
            /** @description El token firmado del enlace del correo */
            token?: string;
        };
        NoticeUnsubscribe: {
            /** @description El negocio al que pertenece el aviso del enlace */
            organizationName: string;
        };
        CreateOrganizationRequest: {
            name: string;
            /** @description Se guarda sin puntos ni espacios: `900.123.456-7` queda `900123456-7` */
            nit: string;
            /**
             * @description Giro del negocio: `liquor_store` licorera, `shoe_store` zapatería. Decide los catálogos iniciales y no cambia después
             * @enum {string}
             */
            businessType: "liquor_store" | "shoe_store";
            /**
             * Format: email
             * @description El de la cuenta si no se envía
             */
            email?: string;
            phone?: string | null;
            address?: string | null;
            city?: string | null;
            department?: string | null;
            taxId?: string | null;
        };
        CreatedOrganization: {
            id: string;
            name: string;
            email: string;
            nit: string | null;
            /**
             * @description Giro del negocio: `liquor_store` licorera, `shoe_store` zapatería
             * @enum {string}
             */
            businessType: "liquor_store" | "shoe_store";
            phone: string | null;
            address: string | null;
            city: string | null;
            department: string | null;
            taxId: string | null;
        };
        Product: {
            id: string;
            name: string;
            sku: string | null;
            barcode: string | null;
            /** @description Precio de venta, en pesos */
            salePrice: number;
            /** @description Costo, en pesos. Solo lo recibe el propietario */
            costPrice?: number;
            /** @description Precio bajo el costo: lo que se pierde por unidad (costo − precio), en pesos; `null` si no está bajo el costo. Solo lo recibe el propietario */
            lossPerUnit?: number | null;
            /** @description Unidades en la organización (no por tienda) */
            currentStock: number;
            /** @description Stock mínimo: en él o por debajo, el stock está bajo */
            minStock: number;
            isActive: boolean;
            /** @description URL absoluta de la imagen, pública; `null` sin imagen */
            imageUrl: string | null;
            description: string | null;
            categoryId: string | null;
            brandId: string | null;
            unitMeasureId: string | null;
            category: {
                id: string;
                name: string;
            } | null;
            brand: {
                id: string;
                name: string;
            } | null;
            unitMeasure: {
                id: string;
                name: string;
                abbreviation: string;
            } | null;
            /** @description Grado de alcohol (licoreras) */
            alcoholGrade: number | null;
            /** @description Volumen (licoreras) */
            volume: number | null;
            /** @description Talla (calzado) */
            size: string | null;
            /** @description Color (calzado) */
            color: string | null;
            /** @description Modelo (calzado) */
            model: string | null;
            /** @description Fecha de creación (ISO 8601) */
            createdAt: string;
            /** @description Última actualización (ISO 8601) */
            updatedAt: string;
        };
        ProductDetail: {
            id: string;
            name: string;
            sku: string | null;
            barcode: string | null;
            /** @description Precio de venta, en pesos */
            salePrice: number;
            /** @description Costo, en pesos. Solo lo recibe el propietario */
            costPrice?: number;
            /** @description Precio bajo el costo: lo que se pierde por unidad (costo − precio), en pesos; `null` si no está bajo el costo. Solo lo recibe el propietario */
            lossPerUnit?: number | null;
            /** @description Unidades en la organización (no por tienda) */
            currentStock: number;
            /** @description Stock mínimo: en él o por debajo, el stock está bajo */
            minStock: number;
            isActive: boolean;
            /** @description URL absoluta de la imagen, pública; `null` sin imagen */
            imageUrl: string | null;
            description: string | null;
            categoryId: string | null;
            brandId: string | null;
            unitMeasureId: string | null;
            category: {
                id: string;
                name: string;
            } | null;
            brand: {
                id: string;
                name: string;
            } | null;
            unitMeasure: {
                id: string;
                name: string;
                abbreviation: string;
            } | null;
            /** @description Grado de alcohol (licoreras) */
            alcoholGrade: number | null;
            /** @description Volumen (licoreras) */
            volume: number | null;
            /** @description Talla (calzado) */
            size: string | null;
            /** @description Color (calzado) */
            color: string | null;
            /** @description Modelo (calzado) */
            model: string | null;
            /** @description Fecha de creación (ISO 8601) */
            createdAt: string;
            /** @description Última actualización (ISO 8601) */
            updatedAt: string;
        };
        ProductRequest: {
            name: string;
            description?: string | null;
            /** @description La `key` que devuelve `POST /images`, de la misma organización; `null` quita la imagen */
            imageKey?: string | null;
            /** @description Único en la organización; vacío es sin SKU */
            sku?: string | null;
            /** @description Único en la organización; vacío es sin código de barras */
            barcode?: string | null;
            /** @description Identificador de la categoría de la organización */
            categoryId?: string | null;
            /** @description Identificador de la marca de la organización */
            brandId?: string | null;
            /** @description Identificador de la unidad de medida de la organización */
            unitMeasureId?: string | null;
            /** @description Costo, en pesos */
            costPrice: number;
            /** @description Precio de venta, en pesos */
            salePrice: number;
            /** @description Stock mínimo; 0 si no se envía al crear */
            minStock?: number;
            /** @description Grado de alcohol (licoreras) */
            alcoholGrade?: number | null;
            /** @description Volumen (licoreras) */
            volume?: number | null;
            /** @description Talla (calzado) */
            size?: string | null;
            /** @description Color (calzado) */
            color?: string | null;
            /** @description Modelo (calzado) */
            model?: string | null;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
            /** @description Stock con que empieza; 0 si no se envía. Después solo cambia con movimientos de stock */
            currentStock?: number;
        };
        UpdateProductRequest: {
            name?: string;
            description?: string | null;
            /** @description La `key` que devuelve `POST /images`, de la misma organización; `null` quita la imagen */
            imageKey?: string | null;
            /** @description Único en la organización; vacío es sin SKU */
            sku?: string | null;
            /** @description Único en la organización; vacío es sin código de barras */
            barcode?: string | null;
            /** @description Identificador de la categoría de la organización */
            categoryId?: string | null;
            /** @description Identificador de la marca de la organización */
            brandId?: string | null;
            /** @description Identificador de la unidad de medida de la organización */
            unitMeasureId?: string | null;
            /** @description Costo, en pesos */
            costPrice?: number;
            /** @description Precio de venta, en pesos */
            salePrice?: number;
            /** @description Stock mínimo; 0 si no se envía al crear */
            minStock?: number;
            /** @description Grado de alcohol (licoreras) */
            alcoholGrade?: number | null;
            /** @description Volumen (licoreras) */
            volume?: number | null;
            /** @description Talla (calzado) */
            size?: string | null;
            /** @description Color (calzado) */
            color?: string | null;
            /** @description Modelo (calzado) */
            model?: string | null;
            /** @description `false` lo desactiva y `true` lo reactiva */
            isActive?: boolean;
        };
        AccountsPayableNext: {
            /**
             * Format: date
             * @description Día de la cuota (AAAA-MM-DD, Colombia)
             */
            dueDate: string;
            /** @description Lo que falta de esa cuota; si dos compras vencen el mismo día, la suma */
            amount: number;
        };
        AccountsPayableSummary: {
            /** @description Suma de los saldos por pagar de todos los proveedores, también los desactivados. No incluye compras pendientes ni sin datos de pago */
            total: number;
            /** @description Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia */
            overdue: number;
            /** @description Cuántos proveedores tienen algo vencido */
            overdueSuppliers: number;
            /** @description Cuántos proveedores tienen saldo */
            suppliers: number;
            upcoming: {
                /** @description Lo que vence entre `from` y `to`, sin lo vencido */
                amount: number;
                /** @description Cuántas cuotas suman ese monto */
                count: number;
                /**
                 * Format: date
                 * @description Hoy en Colombia (AAAA-MM-DD)
                 */
                from: string;
                /**
                 * Format: date
                 * @description Siete días después de hoy, incluido
                 */
                to: string;
            };
        };
        SupplierBalance: {
            supplier: {
                id: string;
                name: string;
                /** @description NIT */
                taxId: string | null;
                /** @description Un proveedor desactivado sigue sumando y se le sigue pagando */
                isActive: boolean;
            };
            /** @description Suma de los saldos por pagar de sus compras y saldos iniciales */
            balance: number;
            /** @description Lo que tiene vencido */
            overdue: number;
            /** @description Su próxima cuota por venir, o `null` si no tiene plan o solo tiene cuotas vencidas */
            next: components["schemas"]["AccountsPayableNext"] | null;
        };
        SupplierDebtLine: {
            /** @description Id de la compra o del saldo inicial */
            id: string;
            purchaseNumber: string;
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            /** @description Compra marcada con Todavía la debo */
            stillOwed: boolean;
            /** @description Día del saldo inicial; `null` en una compra */
            balanceDate: string | null;
            notes: string | null;
            /** Format: date-time */
            purchaseDate: string;
            total: number;
            /** @description Suma de sus pagos */
            paid: number;
            /** @description Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos */
            discounted: number;
            /** @description Saldo por pagar, mayor que 0 */
            balance: number;
            overdue: number;
            plan: components["schemas"]["PaymentPlan"] | null;
            nextInstallment: components["schemas"]["AccountsPayableNext"] | null;
        };
        SupplierOtherLine: {
            id: string;
            purchaseNumber: string;
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            stillOwed: boolean;
            balanceDate: string | null;
            notes: string | null;
            /** @enum {string} */
            status: "PENDING" | "RECEIVED" | "CANCELLED";
            /** @description `PAID` pagada, `OWING` con saldo por pagar, `NO_PAYMENT_DATA` sin datos de pago (recibida antes de registrar pagos en POS: no suma a lo que se debe ni admite pagos); `null` si está pendiente o cancelada, porque todavía no debe nada */
            paymentStatus: ("PAID" | "OWING" | "NO_PAYMENT_DATA") | null;
            /** Format: date-time */
            purchaseDate: string;
            total: number;
            /** @description Los anticipos, si está pendiente */
            paid: number;
        };
        SupplierPaymentLine: {
            id: string;
            purchaseId: string;
            purchaseNumber: string;
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            balanceDate: string | null;
            /** @description Anticipo sobre una compra pendiente */
            advance: boolean;
            /** @description Parte de un pago repartido entre varias compras del proveedor; se edita o se borra por separado */
            split: boolean;
            /** Format: date */
            paymentDate: string;
            amount: number;
            paymentMethod: {
                id: string;
                name: string;
            };
            notes: string | null;
        };
        SupplierDiscountLine: {
            id: string;
            purchaseId: string;
            purchaseNumber: string;
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            balanceDate: string | null;
            /** Format: date */
            discountDate: string;
            amount: number;
            reason: string;
        };
        SupplierAccount: {
            supplier: {
                id: string;
                name: string;
                contactName: string | null;
                taxId: string | null;
                isActive: boolean;
            };
            balance: number;
            overdue: number;
            next: components["schemas"]["AccountsPayableNext"] | null;
            /** @description Lo que se le debe, primero lo que tiene algo vencido */
            debts: components["schemas"]["SupplierDebtLine"][];
            /** @description Sus otras compras, que no suman: las 100 más recientes */
            others: components["schemas"]["SupplierOtherLine"][];
            /** @description Sus pagos, el más reciente primero: los 100 más recientes */
            payments: components["schemas"]["SupplierPaymentLine"][];
            /** @description Sus rebajas, la más reciente primero: las 100 más recientes */
            discounts: components["schemas"]["SupplierDiscountLine"][];
        };
        PaymentAllocationLine: {
            /** @description Id de la compra o del saldo inicial */
            purchaseId: string;
            purchaseNumber: string;
            /**
             * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
             * @enum {string}
             */
            kind: "PURCHASE" | "OPENING_BALANCE";
            /** @description Día del saldo inicial; `null` en una compra */
            balanceDate: string | null;
            /** Format: date-time */
            purchaseDate: string;
            /** @description Lo que se le paga */
            amount: number;
            /** @description Lo que queda debiendo después del pago */
            remaining: number;
            /** @description Tiene plan de pagos */
            plan: boolean;
            /** @description Cuotas que este pago deja pagadas. Un pago con fecha anterior a la primera cuota no cubre ninguna: baja la deuda y recorta las últimas */
            installmentsCovered: number;
            /** @description Cuotas sin pagar antes del pago */
            installmentsPending: number;
            /** @description Cuotas que ya estaban pagadas */
            installmentsPaid: number;
            /** @description Cuotas que quedan sin pagar después del pago, calculadas con su fecha */
            installmentsLeft: number;
        };
        PaymentAllocation: {
            supplierId: string;
            /** @description El monto del pago */
            amount: number;
            /**
             * Format: date
             * @description Día del pago con que se calcularon las cuotas (AAAA-MM-DD, Colombia)
             */
            paymentDate: string;
            /** @description Saldo por pagar del proveedor antes del pago */
            balance: number;
            /** @description En el orden del reparto: primero la cuota sin pagar más vieja; lo que no tiene plan va al final, por fecha. Solo las que reciben algo */
            lines: components["schemas"]["PaymentAllocationLine"][];
        };
        RecordSplitSupplierPaymentRequest: {
            /**
             * Format: date
             * @description Día del pago (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro
             */
            paymentDate?: string;
            /** @description Monto en COP; no puede pasar del saldo del proveedor */
            amount: number;
            /**
             * Format: uuid
             * @description Medio de pago activo de la organización; nunca uno de tipo `CREDIT`
             */
            paymentMethodId: string;
            /** @description Va en cada uno de los pagos */
            notes?: string | null;
            /** @description El reparto de la vista previa (`lines`, en su orden): la API lo vuelve a calcular y, si cambió, no guarda nada (409) */
            allocation: {
                /** Format: uuid */
                purchaseId: string;
                amount: number;
            }[];
        };
        SplitSupplierPayment: {
            /** @description Une los pagos de este reparto; `null` si fue a una sola compra o saldo inicial */
            allocationId: string | null;
            supplierId: string;
            amount: number;
            /** @description Saldo por pagar del proveedor después del pago */
            balance: number;
            /** @description Un pago en cada compra o saldo inicial, en el orden del reparto */
            payments: {
                id: string;
                purchaseId: string;
                purchaseNumber: string;
                /**
                 * @description `PURCHASE` compra con sus productos; `OPENING_BALANCE` saldo inicial: lo que ya se le debía al proveedor antes de POS, sin productos ni stock, que se paga igual que una compra
                 * @enum {string}
                 */
                kind: "PURCHASE" | "OPENING_BALANCE";
                balanceDate: string | null;
                /** Format: date */
                paymentDate: string;
                amount: number;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                notes: string | null;
                createdBy: {
                    id: string;
                    name: string;
                };
                /** Format: date-time */
                createdAt: string;
            }[];
        };
        AccountsReceivableSummary: {
            /** @description Suma de los saldos por cobrar de las ventas a crédito y de los saldos iniciales, también de clientes desactivados y de ventas sin cliente */
            total: number;
            /** @description Lo vencido: el saldo de las ventas y de los saldos iniciales cuyo vencimiento ya pasó en Colombia. Es el total de Ventas filtrada por Vencida más los saldos iniciales vencidos */
            overdue: number;
            /** @description Cuántas filas tienen saldo, contando «Sin cliente» */
            customers: number;
            /** @description Cuántas filas tienen algo vencido, contando «Sin cliente» */
            overdueCustomers: number;
            /** @description Lo que suman las ventas viejas sin cliente, ya incluido en `total` y `overdue`; `null` si no hay */
            withoutCustomer: {
                balance: number;
                overdue: number;
            } | null;
            /** @description Lo que suman los saldos iniciales (lo que se debía antes de POS), ya incluido en `total` y `overdue`; `null` si no hay */
            openingBalances: {
                balance: number;
                overdue: number;
                count: number;
            } | null;
            upcoming: {
                /** @description Saldo de las ventas y los saldos iniciales que vencen entre `from` y `to`, sin lo vencido */
                amount: number;
                /** @description Cuántas ventas y saldos iniciales suman ese monto */
                count: number;
                /**
                 * Format: date
                 * @description Hoy en Colombia (AAAA-MM-DD)
                 */
                from: string;
                /**
                 * Format: date
                 * @description Siete días después de hoy, incluido
                 */
                to: string;
            };
        };
        CustomerReceivable: {
            /** @description `null` en la fila «Sin cliente»: las ventas viejas a crédito que no tienen uno, juntas */
            customer: {
                id: string;
                firstName: string;
                lastName: string;
                document: string | null;
                documentType: string | null;
                phone: string | null;
                /** @description Un cliente desactivado sigue saliendo mientras deba */
                isActive: boolean;
            } | null;
            /** @description Suma de los saldos por cobrar de sus ventas y sus saldos iniciales */
            balance: number;
            /** @description Lo que tiene vencido */
            overdue: number;
            /** @description Cuántas ventas con saldo suma */
            salesCount: number;
            /** @description Cuántos saldos iniciales con saldo suma */
            openingBalancesCount: number;
            /** @description El vencimiento más viejo de esas ventas y saldos iniciales (AAAA-MM-DD, Colombia); `null` si ninguno tiene */
            oldestDueDate: string | null;
        };
        AccountsReceivable: {
            /** @description La tienda que se ve: la pedida por el propietario o la del administrador; `null` si son todas */
            store: {
                id: string;
                name: string;
            } | null;
            summary: components["schemas"]["AccountsReceivableSummary"];
            /** @description Una fila por cliente: primero lo vencido, del vencimiento más viejo al más nuevo; después lo demás por vencimiento */
            customers: components["schemas"]["CustomerReceivable"][];
        };
        WrittenOffSummary: {
            /** @description Cuántos saldos perdidos vigentes */
            count: number;
            /** @description Cuántos son ventas a crédito */
            salesCount: number;
            /** @description Cuántos son saldos iniciales */
            openingBalancesCount: number;
            /** @description Lo que se perdió al marcarlos: el saldo de cada uno ese día */
            lost: number;
            /** @description Lo abonado después de la marca */
            recovered: number;
            /** @description Lo que sigue perdido: `lost` menos `recovered`; no suma en lo que se debe */
            stillLost: number;
        };
        WrittenOffReceivable: {
            /**
             * @description `SALE` una venta a crédito; `OPENING_BALANCE` un saldo inicial
             * @enum {string}
             */
            kind: "SALE" | "OPENING_BALANCE";
            /** @description El id de la venta o del saldo inicial, según `kind` */
            id: string;
            /** @description Número de la venta; `null` en un saldo inicial */
            number: string | null;
            /** @description `null` en una venta vieja sin cliente */
            customer: {
                id: string;
                name: string;
            } | null;
            store: {
                id: string;
                name: string;
            };
            /** @description El vencimiento de siempre (AAAA-MM-DD, Colombia): el que vuelve si se deshace la marca; `null` si no tiene */
            dueDate: string | null;
            /** @description ISO 8601: cuándo se dio por perdido */
            markedAt: string;
            reason: string;
            /** @description Quién lo marcó: siempre un propietario */
            markedBy: {
                id: string;
                name: string;
            };
            /** @description Lo que se perdió: el saldo del día de la marca, sin los abonos anteriores */
            lost: number;
            /** @description Lo abonado después de la marca */
            recovered: number;
            /** @description Lo que sigue perdido: `lost` menos `recovered` */
            stillLost: number;
        };
        WrittenOffReceivables: {
            /** @description La tienda que se ve: la pedida por el propietario o la del administrador; `null` si son todas */
            store: {
                id: string;
                name: string;
            } | null;
            summary: components["schemas"]["WrittenOffSummary"];
            /** @description Los saldos perdidos vigentes, el más reciente primero */
            rows: components["schemas"]["WrittenOffReceivable"][];
        };
        CustomerAccount: {
            /** @description `null` en la cuenta «Sin cliente» */
            customer: {
                id: string;
                firstName: string;
                lastName: string;
                document: string | null;
                documentType: string | null;
                phone: string | null;
                /** @description Un cliente desactivado se ve mientras deba */
                isActive: boolean;
                /** @description ISO 8601: desde cuándo es cliente */
                createdAt: string;
            } | null;
            /** @description La tienda del administrador, la única que ve; `null` para el propietario, que ve todas */
            store: {
                id: string;
                name: string;
            } | null;
            summary: {
                /** @description Saldo por cobrar: la suma de lo que falta en sus ventas y sus saldos iniciales. Es la cifra de su fila en `GET /accounts-receivable` */
                balance: number;
                /** @description Lo vencido de ese saldo */
                overdue: number;
                /** @description Cuántas ventas con saldo suma */
                salesCount: number;
                /** @description Cuántos saldos iniciales con saldo suma */
                openingBalancesCount: number;
                /** @description En cuántas tiendas debe */
                storesCount: number;
                upcoming: {
                    /** @description Saldo de lo que vence entre `from` y `to`, sin lo vencido */
                    amount: number;
                    count: number;
                    /** Format: date */
                    from: string;
                    /** Format: date */
                    to: string;
                };
            };
            /** @description Las ventas y los saldos iniciales con saldo, lo que vence primero a lo último y lo que no tiene fecha al final */
            debts: {
                /**
                 * @description `SALE` una venta a crédito; `OPENING_BALANCE` un saldo inicial, lo que debía antes de POS
                 * @enum {string}
                 */
                kind: "SALE" | "OPENING_BALANCE";
                /** @description La venta; `null` en un saldo inicial */
                saleId: string | null;
                /** @description Número de la venta; `null` en un saldo inicial */
                saleNumber: string | null;
                /** @description El saldo inicial; `null` en una venta */
                openingBalanceId: string | null;
                /**
                 * Format: date
                 * @description Día de la venta en Colombia; en un saldo inicial, el día en que se anotó
                 */
                saleDate: string;
                /** @description Vencimiento (AAAA-MM-DD, Colombia); `null` si no tiene */
                dueDate: string | null;
                total: number;
                /** @description Lo abonado, sin los pagos con medio Crédito ni los borrados */
                paid: number;
                /** @description Lo que falta: total menos lo abonado */
                balance: number;
                /**
                 * @description `OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `UNDATED` sin vencimiento
                 * @enum {string}
                 */
                state: "OVERDUE" | "UPCOMING" | "LATER" | "UNDATED";
                store: {
                    id: string;
                    name: string;
                };
            }[];
            /** @description Lo que se dio por perdido de este cliente, aparte: no suma en `summary` ni en `debts` */
            writtenOff: {
                summary: components["schemas"]["WrittenOffSummary"];
                rows: components["schemas"]["WrittenOffReceivable"][];
            };
            /** @description Los últimos 50 abonos a sus ventas a crédito y a sus saldos iniciales (también a los ya saldados), del más reciente al más antiguo */
            payments: {
                id: string;
                /** @description ISO 8601 */
                paymentDate: string;
                amount: number;
                /** @description El reparto que lo hizo, el mismo `allocationId` de `POST /customers/{id}/payments`; `null` si no vino de un reparto o es anterior a #939 */
                allocationId: string | null;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                /** @description La venta del abono; `null` si es de un saldo inicial */
                sale: {
                    id: string;
                    saleNumber: string;
                } | null;
                /** @description El saldo inicial del abono; `null` si es de una venta */
                openingBalance: {
                    id: string;
                } | null;
                store: {
                    id: string;
                    name: string;
                };
            }[];
        };
        CollectionMessage: {
            customer: {
                id: string;
                firstName: string;
            };
            /** @description Por qué no hay mensaje: `NO_PHONE` sin un celular colombiano de 10 dígitos, `NO_BALANCE` sin saldo en lo que se ve. `null` si hay mensaje */
            unavailable: ("NO_PHONE" | "NO_BALANCE") | null;
            /** @description El celular para WhatsApp: indicativo 57 y 10 dígitos, sin espacios ni signos */
            phone: string | null;
            /** @description El mismo celular para mostrar: +57 300 482 1937 */
            phoneLabel: string | null;
            /** @description El texto de cobro, con las cifras que ve quien lo pide */
            message: string | null;
            /** @description Enlace wa.me que abre WhatsApp con `message` escrito; POS no envía nada */
            url: string | null;
            /** @description Advertencias que no bloquean: fuera del horario de la Ley 2300 de 2023, domingo, festivo o un mensaje ya abierto hoy a ese cliente */
            warnings: {
                /** @enum {string} */
                kind: "SUNDAY" | "HOLIDAY" | "OUT_OF_HOURS" | "ALREADY_OPENED";
                /** @description Lo principal de la advertencia, para ir en negrilla */
                title: string;
                /** @description El resto de la advertencia */
                detail: string;
            }[];
        };
        CollectionMessageOpened: {
            /** @description ISO 8601 */
            openedAt: string;
        };
        CustomerPaymentAllocation: {
            customerId: string;
            /** @description El monto pedido */
            amount: number;
            /** @description Lo que debe el cliente en lo que ve quien cobra: es lo máximo que se puede recibir. Si `amount` lo pasa, `lines` reparte solo hasta aquí */
            balance: number;
            /** @description La tienda del administrador, la única que cobra; `null` para el propietario, que cobra en todas */
            store: {
                id: string;
                name: string;
            } | null;
            /** @description Cada venta y saldo inicial con saldo, en el orden del reparto: primero lo que vence antes, lo que no tiene vencimiento al final y los empates por fecha de la venta o del saldo inicial */
            lines: {
                /**
                 * @description `SALE` una venta a crédito; `OPENING_BALANCE` un saldo inicial
                 * @enum {string}
                 */
                kind: "SALE" | "OPENING_BALANCE";
                /** @description La venta; `null` en un saldo inicial */
                saleId: string | null;
                /** @description Número de la venta; `null` en un saldo inicial */
                saleNumber: string | null;
                /** @description El saldo inicial; `null` en una venta */
                openingBalanceId: string | null;
                /**
                 * Format: date
                 * @description Día de la venta en Colombia; en un saldo inicial, el día en que se anotó
                 */
                saleDate: string;
                /** @description Vencimiento (AAAA-MM-DD, Colombia); `null` si no tiene */
                dueDate: string | null;
                /**
                 * @description `OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `UNDATED` sin vencimiento
                 * @enum {string}
                 */
                state: "OVERDUE" | "UPCOMING" | "LATER" | "UNDATED";
                store: {
                    id: string;
                    name: string;
                };
                /** @description Lo que falta antes del abono */
                balance: number;
                /** @description Lo que se le abona; 0 si el monto no alcanza a llegar */
                amount: number;
                /** @description Lo que queda después del abono */
                remaining: number;
            }[];
        };
        SplitCustomerPaymentRequest: {
            /** @description Lo que entregó el cliente; no puede pasar de lo que debe en lo que ve quien cobra */
            amount: number;
            /**
             * Format: uuid
             * @description Medio de pago activo; «Crédito» se rechaza
             */
            paymentMethodId: string;
            reference?: string | null;
            /** @description Va en cada abono del reparto */
            notes?: string | null;
            /** @description El reparto de la vista previa, solo lo que recibe algo y en su orden: cada parte lleva `saleId` o `openingBalanceId`. Si ya no es el que calcula POS, 409 sin guardar nada */
            allocation: {
                /**
                 * Format: uuid
                 * @description La venta que recibe esta parte
                 */
                saleId?: string;
                /**
                 * Format: uuid
                 * @description El saldo inicial que recibe esta parte
                 */
                openingBalanceId?: string;
                amount: number;
            }[];
        };
        SplitCustomerPayment: {
            /** @description Une los abonos del reparto en la Bitácora; `null` si quedó en una sola venta */
            allocationId: string | null;
            customerId: string;
            amount: number;
            /** @description Lo que el cliente sigue debiendo en lo que ve quien cobra */
            balance: number;
            /** @description Un abono por venta o saldo inicial, en el orden del reparto */
            payments: {
                /** @description Id del abono: se corrige o se borra en `/sales/{id}/payments/{paymentId}` o en `/accounts-receivable/opening-balances/{id}/payments/{paymentId}` */
                id: string;
                /** @enum {string} */
                kind: "SALE" | "OPENING_BALANCE";
                /** @description `null` en un saldo inicial */
                saleId: string | null;
                /** @description `null` en un saldo inicial */
                saleNumber: string | null;
                /** @description `null` en una venta */
                openingBalanceId: string | null;
                amount: number;
                /** @description Lo que le queda a la venta o al saldo inicial; 0 si quedó pagado */
                remaining: number;
            }[];
        };
        CreateCustomerOpeningBalanceRequest: {
            /**
             * Format: uuid
             * @description Cliente del negocio, también uno desactivado
             */
            customerId?: string;
            /** @description Cliente nuevo, creado en la misma transacción (queda en la Bitácora como cualquier cliente) */
            customer?: {
                firstName: string;
                lastName: string;
                /** @description Opcional; vacío o `null` lo borra */
                document?: string | null;
                /** @description Opcional; vacío o `null` lo borra */
                documentType?: string | null;
                /** @description Opcional; vacío o `null` lo borra */
                phone?: string | null;
            };
            /**
             * Format: uuid
             * @description Tienda donde se le fió: de ella depende qué administrador lo ve
             */
            storeId: string;
            /** @description Lo que debe hoy, en COP */
            amount: number;
            /**
             * Format: date
             * @description Cuándo vence (AAAA-MM-DD, Colombia); puede ser una fecha pasada, y entonces sale vencido
             */
            dueDate: string;
            notes?: string | null;
        };
        UpdateCustomerOpeningBalanceRequest: {
            /**
             * Format: uuid
             * @description Otro cliente del negocio
             */
            customerId?: string;
            /**
             * Format: uuid
             * @description Otra tienda del negocio
             */
            storeId?: string;
            /** @description Monto nuevo */
            amount?: number;
            /**
             * Format: date
             * @description Vencimiento nuevo; puede ser una fecha pasada
             */
            dueDate?: string;
            notes?: string | null;
        };
        CustomerOpeningBalancePaymentRequest: {
            /**
             * Format: uuid
             * @description Medio de pago activo; «Crédito» se rechaza
             */
            paymentMethodId: string;
            /** @description No puede superar lo que falta del saldo inicial */
            amount: number;
            reference?: string | null;
            notes?: string | null;
        };
        UpdateCustomerOpeningBalancePaymentRequest: {
            /** @description No puede superar lo que falta del saldo inicial */
            amount?: number;
            reference?: string | null;
            notes?: string | null;
            /**
             * Format: date-time
             * @description Fecha en que se recibió el abono
             */
            paymentDate?: string;
        };
        CustomerOpeningBalance: {
            id: string;
            customer: {
                id: string;
                firstName: string;
                lastName: string;
                document: string | null;
                documentType: string | null;
                phone: string | null;
                isActive: boolean;
            };
            store: {
                id: string;
                name: string;
            };
            /** @description Lo que debía al anotarlo */
            amount: number;
            /** @description Lo abonado */
            paid: number;
            /** @description Lo que falta */
            balance: number;
            /**
             * Format: date
             * @description Vencimiento (AAAA-MM-DD, Colombia)
             */
            dueDate: string;
            /**
             * @description `OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `WRITTEN_OFF` se dio por perdido y no está vencido
             * @enum {string}
             */
            state: "OVERDUE" | "UPCOMING" | "LATER" | "UNDATED" | "WRITTEN_OFF";
            notes: string | null;
            /** @description ISO 8601: cuándo se anotó */
            createdAt: string;
            /** @description Quién lo anotó */
            createdBy: {
                id: string;
                name: string;
            };
            /** @description Sus abonos, del más reciente al más antiguo. Se corrigen o se borran en `/accounts-receivable/opening-balances/{id}/payments/{paymentId}` */
            payments: {
                id: string;
                /** @description ISO 8601 */
                paymentDate: string;
                amount: number;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
                reference: string | null;
                notes: string | null;
                /** @description Por qué quien pregunta no puede corregir ni borrar este abono (turno en cierre, cerrado o de otra persona); `null` si puede */
                lockReason: string | null;
                /** @description Entró después de dar el saldo por perdido: cuenta como recuperado */
                recovered: boolean;
            }[];
            /** @description Si quien pregunta puede editarlo o borrarlo: solo el propietario, mientras no tenga abonos ni esté perdido */
            canChange: boolean;
            /** @description Saldo perdido vigente; `null` si no está perdido */
            writeOff: components["schemas"]["ReceivableWriteOff"] | null;
        };
        CustomerOpeningBalanceRemoved: {
            id: string;
        };
        PaymentReceiptUpload: {
            /** @description Clave de la foto: `<organización>/payment-receipts/<uuid>.webp`. Se asocia a un pago con `POST /purchases/{id}/payments/{paymentId}/receipts` */
            key: string;
        };
        PaymentReceipts: {
            /** @description Los soportes del pago, del primero al último */
            receipts: components["schemas"]["PaymentReceipt"][];
        };
        AttachPaymentReceipt: {
            /** @description La clave que devolvió `POST /payment-receipts` */
            key: string;
        };
        CustomerSummaryReport: {
            /** @description Clientes del negocio */
            totalCustomers: number;
            /** @description Clientes con al menos una compra en el rango */
            activeCustomers: number;
            /** @description Clientes creados en el rango. No es el `newCustomers` de la retención, que cuenta compras */
            newCustomers: number;
            /** @description Ventas a clientes en el rango (las anuladas no cuentan; las a crédito sí) */
            totalPurchases: number;
            /** @description Compra promedio, en pesos colombianos (COP) */
            averagePurchaseValue: number;
            /** @description Lo vendido a clientes dividido entre los clientes activos, en pesos colombianos (COP) */
            customerLifetimeValue: number;
        };
        TopCustomersReport: {
            /** @description Clientes que compraron en el rango, del que más gastó al que menos */
            data: {
                customerId: string;
                customerName: string;
                email: string | null;
                /** @description Compras en el rango */
                totalPurchases: number;
                /** @description Lo que compró, en pesos colombianos (COP) */
                totalSpent: number;
                /** @description Compra promedio, en pesos colombianos (COP) */
                averageTicket: number;
                /**
                 * Format: date
                 * @description Día de su última compra (AAAA-MM-DD, hora de Colombia)
                 */
                lastPurchaseDay: string;
                /** @description Compras por cada 30 días del rango, con dos decimales */
                frequency: number;
            }[];
        };
        CustomerSegmentsReport: {
            /** @description Los 4 segmentos, o ninguno si nadie compró. Ordenados por gasto, VIP es el 10 % de los clientes, Premium el 20 % siguiente, Regular el 40 % siguiente (cada uno al menos un cliente) y Ocasional el resto */
            data: {
                /** @enum {string} */
                segment: "VIP" | "Premium" | "Regular" | "Ocasional";
                customerCount: number;
                /** @description Lo que compró el segmento, en pesos colombianos (COP) */
                totalRevenue: number;
                /** @description Lo que compró en promedio cada cliente, en pesos colombianos (COP) */
                averageSpent: number;
                /** @description Parte de lo comprado por todos los segmentos, en porcentaje con dos decimales */
                percentage: number;
            }[];
        };
        CustomerRetentionReport: {
            /** @description Clientes activos sobre todos los clientes, en porcentaje con dos decimales */
            retentionRate: number;
            /** @description Tasa de abandono: lo que falta para 100, en porcentaje con dos decimales */
            churnRate: number;
            /** @description Su última compra del rango fue hace 30 días o menos, en días de Colombia contados desde hoy */
            activeCustomers: number;
            /** @description Todos los demás, hayan comprado o no */
            inactiveCustomers: number;
            /** @description Con una sola compra en el rango. No es el `newCustomers` del resumen, que cuenta los clientes creados */
            newCustomers: number;
            /** @description Con más de una compra en el rango */
            returningCustomers: number;
            /** @description Días entre compras de los recurrentes, con un decimal */
            averageDaysBetweenPurchases: number;
        };
        CustomerActivityReport: {
            /** @description Los 5 grupos según los días de Colombia desde la última compra del rango: 0-30, 31-90, 91-180, más de 180 y sin compras en el rango */
            data: {
                /** @description Nombre del grupo */
                segment: string;
                customerCount: number;
                /** @description Parte de todos los clientes, en porcentaje con dos decimales */
                percentage: number;
                /** @description Lo que gastó en el rango cada cliente, en promedio, en pesos colombianos (COP) */
                averageSpent: number;
                /** @description Promedio de los días de Colombia entre la última compra del rango de cada cliente del grupo y hoy, redondeado al entero; `null` si el grupo no tiene clientes y en los que no compraron */
                daysSinceLastPurchase: number | null;
            }[];
        };
        CustomerCohortsReport: {
            /** @description Las 12 cohortes más recientes, de la más nueva a la más antigua */
            data: {
                /** @description Mes de la primera compra (AAAA-MM, hora de Colombia); con `storeId`, de la primera compra en esa tienda */
                cohortMonth: string;
                /** @description Clientes que compraron por primera vez ese mes */
                cohortSize: number;
                /** @description 13 meses: el de la primera compra y los 12 siguientes */
                retentionByMonth: {
                    /** @description Meses después de la primera compra; 0 es el mismo mes */
                    month: number;
                    /** @description Ese mes (AAAA-MM) */
                    calendarMonth: string;
                    /** @description Cuántos del grupo compraron ese mes */
                    retainedCustomers: number;
                    /** @description Parte del grupo que compró ese mes, en porcentaje con dos decimales */
                    retentionRate: number;
                }[];
            }[];
        };
        StockStatusProduct: {
            productId: string;
            productName: string;
            sku: string | null;
            /** @description Stock de hoy */
            currentStock: number;
            category: string | null;
            brand: string | null;
            /** @description Abreviatura de la unidad de medida */
            unitMeasure: string | null;
            /** @description Stock mínimo */
            minStock: number;
            /** @description Costo promedio, en pesos colombianos (COP) */
            costPrice: number;
            /** @description Stock por costo, en pesos colombianos (COP) */
            stockValue: number;
            /**
             * @description `OUT`: agotado. `LOW`: en el mínimo o por debajo. `OK`: por encima
             * @enum {string}
             */
            status: "OK" | "LOW" | "OUT";
        };
        StockStatusReport: {
            /** @description De los productos que pasan los filtros */
            summary: {
                totalProducts: number;
                /** @description Valor del stock al costo, en pesos colombianos (COP) */
                totalStockValue: number;
                /** @description Con stock bajo, sin contar los agotados */
                lowStockCount: number;
                /** @description Agotados */
                outOfStockCount: number;
                /** @description Unidades en stock por producto, en promedio */
                averageStockLevel: number;
            };
            /** @description Productos activos, por nombre */
            data: components["schemas"]["StockStatusProduct"][];
            /** @description Los agotados y después los de stock bajo */
            alerts: components["schemas"]["StockStatusProduct"][];
        };
        InventoryValuationReport: {
            summary: {
                /** @description Valor del stock al costo, en pesos colombianos (COP) */
                totalInventoryValue: number;
                totalProducts: number;
                /** @description Valor en COP por nombre de categoría */
                valueByCategory: {
                    [key: string]: number;
                };
                /** @description Valor en COP por nombre de marca */
                valueByBrand: {
                    [key: string]: number;
                };
            };
            /** @description Productos activos, del de mayor valor al de menor */
            data: {
                productId: string;
                productName: string;
                sku: string | null;
                /** @description Stock de hoy */
                currentStock: number;
                category: string | null;
                brand: string | null;
                /** @description Abreviatura de la unidad de medida */
                unitMeasure: string | null;
                /** @description Costo promedio, en pesos colombianos (COP) */
                costPrice: number;
                /** @description Stock por costo, en pesos colombianos (COP) */
                totalValue: number;
            }[];
        };
        InventoryRotationReport: {
            summary: {
                /** @description Rotación anual promedio de los productos */
                averageRotationRate: number;
                /** @description Con rotación de 10 o más */
                fastMovingCount: number;
                /** @description Con ventas y rotación menor de 10 */
                slowMovingCount: number;
                /** @description Sin ventas en el rango */
                noMovementCount: number;
            };
            /** @description Productos activos, del de mayor rotación al de menor */
            data: {
                productId: string;
                productName: string;
                sku: string | null;
                /** @description Stock de hoy */
                currentStock: number;
                category: string | null;
                brand: string | null;
                /** @description Abreviatura de la unidad de medida */
                unitMeasure: string | null;
                /** @description Unidades vendidas en el rango */
                totalSold: number;
                /** @description 365 dividido por la rotación; 0 sin ventas */
                daysInInventory: number;
                /** @description Veces al año que se vende el inventario promedio (stock de hoy más lo vendido, entre 2), al ritmo del rango */
                rotationRate: number;
                /**
                 * @description A: 10 o más. B: 5 o más. C: menos de 5
                 * @enum {string}
                 */
                classification: "A" | "B" | "C";
            }[];
        };
        StockMovementsReport: {
            /** @description De todos los movimientos del rango */
            summary: {
                totalMovements: number;
                /** @description Unidades de las entradas */
                totalIn: number;
                /** @description Unidades de las salidas */
                totalOut: number;
                /** @description Suma de las cantidades de los ajustes (cada una es el stock que dejó) */
                totalAdjustments: number;
            };
            /** @description Los 1.000 más recientes, del más nuevo al más antiguo */
            data: {
                movementId: string;
                productId: string;
                productName: string;
                /**
                 * @description Entrada, salida o ajuste
                 * @enum {string}
                 */
                type: "IN" | "OUT" | "ADJUSTMENT";
                /** @description Unidades que entraron o salieron; en un ajuste, el stock que dejó */
                quantity: number;
                previousStock: number;
                newStock: number;
                /** @description Vacío si no se anotó */
                reason: string;
                /**
                 * Format: date-time
                 * @description Cuándo se hizo (ISO 8601, en UTC)
                 */
                date: string;
                /** @description Quién lo hizo; `Sistema` si no quedó nadie */
                userName: string;
            }[];
        };
        SalesReport: {
            summary: {
                /** @description Número de ventas (las anuladas no cuentan; las a crédito sí) */
                totalSales: number;
                /** @description Total vendido, en pesos colombianos (COP) */
                totalRevenue: number;
                /** @description Costo de lo vendido, con el costo que cada producto tenía al venderse, en pesos colombianos (COP) */
                totalCost: number;
                /** @description Utilidad: vendido menos costo, en pesos colombianos (COP) */
                totalProfit: number;
                /** @description Utilidad sobre lo vendido, en porcentaje con dos decimales */
                profitMargin: number;
                /** @description Venta promedio, en pesos colombianos (COP) */
                averageTicket: number;
                /** @description Unidades vendidas */
                totalItems: number;
            };
            /** @description Una fila por periodo con ventas, del más antiguo al más reciente */
            data: {
                /**
                 * Format: date
                 * @description Primer día del periodo (AAAA-MM-DD, hora de Colombia)
                 */
                period: string;
                salesCount: number;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                /** @description Costo, en pesos colombianos (COP) */
                cost: number;
                /** @description Utilidad, en pesos colombianos (COP) */
                profit: number;
                /** @description Utilidad sobre lo vendido, en porcentaje con dos decimales */
                profitMargin: number;
                /** @description Unidades vendidas */
                itemsSold: number;
            }[];
        };
        SalesByProductReport: {
            /** @description Productos vendidos, del que más vendió al que menos */
            data: {
                productId: string;
                productName: string;
                /** @description Unidades vendidas */
                quantity: number;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                /** @description Costo, con el costo que el producto tenía al venderse, en pesos colombianos (COP) */
                cost: number;
                /** @description Utilidad, en pesos colombianos (COP) */
                profit: number;
                /** @description Utilidad sobre lo vendido, en porcentaje con dos decimales */
                profitMargin: number;
                category: string | null;
                brand: string | null;
                /** @description Abreviatura de la unidad de medida */
                unitMeasure: string | null;
                /** @description Volumen en ml (licorera) */
                volume: number | null;
                /** @description Grado de alcohol en % (licorera) */
                alcoholGrade: number | null;
                /** @description Talla (zapatería) */
                size: string | null;
                /** @description Color (zapatería) */
                color: string | null;
            }[];
        };
        SalesByCategoryReport: {
            /** @description Categorías, de la que más vendió a la que menos */
            data: {
                /** @description `null`: los productos sin categoría */
                categoryId: string | null;
                categoryName: string;
                /** @description Ventas con al menos un producto de la categoría */
                salesCount: number;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                /** @description Costo, en pesos colombianos (COP) */
                cost: number;
                /** @description Utilidad, en pesos colombianos (COP) */
                profit: number;
                /** @description Utilidad sobre lo vendido, en porcentaje con dos decimales */
                profitMargin: number;
                /** @description Parte del total vendido de todas las categorías, en porcentaje con dos decimales */
                percentage: number;
            }[];
        };
        SalesByPaymentMethodReport: {
            /** @description Lo cobrado por medio de pago, del mayor al menor. Cada pago cuenta el día en que se pagó, no el de la venta, y el medio Crédito no cuenta: es deuda, no dinero */
            data: {
                paymentMethodId: string;
                paymentMethodName: string;
                /** @enum {string} */
                paymentType: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                /** @description Pagos recibidos con el medio, abonos incluidos */
                transactionCount: number;
                /** @description Lo cobrado, en pesos colombianos (COP) */
                totalAmount: number;
                /** @description Pago promedio, en pesos colombianos (COP) */
                averageTicket: number;
                /** @description Parte de todo lo cobrado, en porcentaje con dos decimales */
                percentage: number;
            }[];
        };
        SalesBySellerReport: {
            /** @description Vendedores, del que más vendió al que menos */
            data: {
                sellerId: string;
                sellerName: string;
                salesCount: number;
                /** @description Total vendido, en pesos colombianos (COP) */
                totalRevenue: number;
                /** @description Venta promedio, en pesos colombianos (COP) */
                averageTicket: number;
                /** @description Unidades vendidas */
                totalItems: number;
            }[];
        };
        ReportExportRequest: {
            /**
             * @description El reporte que se exporta a Excel
             * @enum {string}
             */
            report: "sales.detailed" | "sales.by_product" | "sales.by_category" | "sales.by_payment_method" | "sales.by_seller" | "financial.cash_flow" | "financial.profit_loss" | "financial.profitability" | "inventory.stock_status" | "inventory.valuation" | "inventory.rotation" | "inventory.movements" | "customers.top" | "customers.segments" | "customers.retention" | "payables.debts" | "loans.list" | "receivables.debts" | "receivables.written_off";
            /** @description Los filtros con que se armó el reporte. `from` y `to` en todos salvo `inventory.stock_status` e `inventory.valuation`, que son del stock de hoy y no los llevan */
            filters: {
                /**
                 * Format: date
                 * @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia)
                 */
                from?: string;
                /**
                 * Format: date
                 * @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)
                 */
                to?: string;
                /**
                 * Format: uuid
                 * @description Solo esta tienda
                 */
                storeId?: string;
                /**
                 * @description Agrupación; solo en `sales.detailed`
                 * @enum {string}
                 */
                period?: "day" | "week" | "month" | "year";
            };
        };
        ReportExport: {
            /** @enum {string} */
            report: "sales.detailed" | "sales.by_product" | "sales.by_category" | "sales.by_payment_method" | "sales.by_seller" | "financial.cash_flow" | "financial.profit_loss" | "financial.profitability" | "inventory.stock_status" | "inventory.valuation" | "inventory.rotation" | "inventory.movements" | "customers.top" | "customers.segments" | "customers.retention" | "payables.debts" | "loans.list" | "receivables.debts" | "receivables.written_off";
            /** @description Los filtros con que se armó el reporte. `from` y `to` en todos salvo `inventory.stock_status` e `inventory.valuation`, que son del stock de hoy y no los llevan */
            filters: {
                /**
                 * Format: date
                 * @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia)
                 */
                from?: string;
                /**
                 * Format: date
                 * @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia)
                 */
                to?: string;
                /**
                 * Format: uuid
                 * @description Solo esta tienda
                 */
                storeId?: string;
                /**
                 * @description Agrupación; solo en `sales.detailed`
                 * @enum {string}
                 */
                period?: "day" | "week" | "month" | "year";
            };
            /**
             * Format: date-time
             * @description Cuándo quedó en la Bitácora
             */
            exportedAt: string;
        };
        CashFlowReport: {
            summary: {
                /** @description Entradas: lo cobrado más los préstamos recibidos (la plata entregada, por la fecha de la entrada), en pesos colombianos (COP) */
                cashInflows: number;
                /** @description Entradas por préstamos recibidos: lo entregado de cada préstamo con entrada, en la fecha de la entrada. Un préstamo sin entrada no suma. Con `storeId` es 0, porque un préstamo no es de una tienda, en pesos colombianos (COP) */
                loanInflows: number;
                /** @description Salidas por gastos: los gastos no borrados del rango, por la fecha del gasto. Con `storeId`, solo los de esa tienda, sin los de todo el negocio, en pesos colombianos (COP) */
                expenseOutflows: number;
                /** @description Salidas por pagos a proveedores: los pagos no borrados del rango, por la fecha de cada pago. Con `storeId` es 0, porque una compra no es de una tienda, en pesos colombianos (COP) */
                supplierPaymentOutflows: number;
                /** @description Salidas por pagos de préstamos: cada pago completo (capital e intereses) no borrado del rango, por su fecha. Con `storeId` es 0, en pesos colombianos (COP) */
                loanPaymentOutflows: number;
                /** @description Salidas: los gastos, los pagos a proveedores y los pagos de préstamos. Las compras, los retiros de caja, las devoluciones y las rebajas no cuentan, en pesos colombianos (COP) */
                cashOutflows: number;
                /** @description Entradas menos los gastos, los pagos a proveedores y los pagos de préstamos, en pesos colombianos (COP) */
                netCashFlow: number;
                /** @description Lo cobrado y lo recibido en préstamos con cada medio de pago, del mayor al menor */
                cashByMethod: {
                    /** @description Nombre del medio de pago */
                    method: string;
                    /** @description Lo cobrado y lo recibido en préstamos, en pesos colombianos (COP) */
                    amount: number;
                }[];
                /** @description Lo gastado y lo pagado a proveedores y en préstamos con cada medio de pago, del mayor al menor */
                outflowsByMethod: {
                    /** @description Nombre del medio de pago */
                    method: string;
                    /** @description Lo gastado y lo pagado a proveedores y en préstamos, en pesos colombianos (COP) */
                    amount: number;
                }[];
            };
            /** @description Una fila por periodo según el largo del rango: por día hasta 8 días, por semana (de lunes a domingo) hasta 61 y por mes hasta 366; por año con 367. Solo los periodos con cobros, gastos, pagos a proveedores o préstamos, del más antiguo al más reciente */
            data: {
                /**
                 * Format: date
                 * @description Primer día del periodo (AAAA-MM-DD, hora de Colombia)
                 */
                period: string;
                /** @description Entradas, en pesos colombianos (COP) */
                inflows: number;
                /** @description Salidas: gastos, pagos a proveedores y pagos de préstamos, en pesos colombianos (COP) */
                outflows: number;
                /** @description Salidas por gastos, en pesos colombianos (COP) */
                expenseOutflows: number;
                /** @description Salidas por pagos a proveedores, en pesos colombianos (COP) */
                supplierPaymentOutflows: number;
                /** @description Entradas por préstamos recibidos, en pesos colombianos (COP) */
                loanInflows: number;
                /** @description Salidas por pagos de préstamos, en pesos colombianos (COP) */
                loanPaymentOutflows: number;
                /** @description Neto, en pesos colombianos (COP) */
                net: number;
            }[];
        };
        ProfitLossReport: {
            summary: {
                /** @description Total vendido (las ventas anuladas no cuentan; las a crédito sí), en pesos colombianos (COP) */
                totalRevenue: number;
                /** @description Costo de lo vendido, con el costo que cada producto tenía al venderse, en pesos colombianos (COP) */
                costOfGoodsSold: number;
                /** @description Ganancia bruta: vendido menos costo, en pesos colombianos (COP) */
                grossProfit: number;
                /** @description Ganancia bruta sobre lo vendido, en porcentaje con dos decimales */
                grossMargin: number;
                /** @description Gastos de operación: los gastos no borrados del rango, por la fecha del gasto. Con `storeId`, solo los de esa tienda, sin los de todo el negocio. Las compras de mercancía no cuentan, en pesos colombianos (COP) */
                operatingExpenses: number;
                /** @description Los gastos de operación por categoría, de la mayor a la menor */
                expensesByCategory: {
                    /** @description Categoría de gasto, también si está desactivada */
                    categoryId: string;
                    categoryName: string;
                    /** @description Gastado en la categoría, en pesos colombianos (COP) */
                    amount: number;
                }[];
                /** @description Intereses y otros cobros de préstamos: la parte de intereses de cada pago, por la fecha del pago, más lo descontado al desembolsar, en la fecha del préstamo. Con `storeId` es 0. El capital que se recibe o se devuelve no cuenta, en pesos colombianos (COP) */
                loanInterest: number;
                /** @description Dados por perdidos: lo que faltaba de cada venta a crédito el día en que se dio por perdido. Los saldos iniciales y las ventas anuladas no cuentan. Con `storeId`, solo los de esa tienda, en pesos colombianos (COP) */
                writtenOff: number;
                /** @description Recuperados: cada abono a un saldo perdido, el día en que se registró, y lo que seguía perdido al deshacer la marca, el día en que se deshizo, en pesos colombianos (COP) */
                recovered: number;
                /** @description Saldos perdidos: recuperados menos dados por perdidos. Negativo resta de la ganancia neta; positivo suma, en pesos colombianos (COP) */
                lostBalances: number;
                /** @description Ganancia neta: ganancia bruta menos gastos de operación, menos intereses y otros cobros, más saldos perdidos (que pueden restar), en pesos colombianos (COP) */
                netProfit: number;
                /** @description Ganancia neta sobre lo vendido, en porcentaje con dos decimales */
                netMargin: number;
            };
            /** @description Una fila por periodo según el largo del rango: por día hasta 8 días, por semana (de lunes a domingo) hasta 61 y por mes hasta 366; por año con 367. Solo los periodos con ventas, gastos, intereses o saldos perdidos, del más antiguo al más reciente */
            data: {
                /**
                 * Format: date
                 * @description Primer día del periodo (AAAA-MM-DD, hora de Colombia)
                 */
                period: string;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                /** @description Costo de lo vendido, en pesos colombianos (COP) */
                cogs: number;
                /** @description Ganancia bruta, en pesos colombianos (COP) */
                grossProfit: number;
                /** @description Gastos de operación, en pesos colombianos (COP) */
                operatingExpenses: number;
                /** @description Intereses y otros cobros de préstamos, en pesos colombianos (COP) */
                loanInterest: number;
                /** @description Saldos perdidos: recuperados menos dados por perdidos, en pesos colombianos (COP) */
                lostBalances: number;
                /** @description Ganancia neta, en pesos colombianos (COP) */
                netProfit: number;
            }[];
        };
        ProfitabilityReport: {
            /** @description Productos vendidos, del de mayor margen al de menor */
            byProduct: {
                productId: string;
                productName: string;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                /** @description Costo, con el costo que cada producto tenía al venderse, en pesos colombianos (COP) */
                cost: number;
                /** @description Ganancia, en pesos colombianos (COP) */
                profit: number;
                /** @description Ganancia sobre lo vendido, en porcentaje con dos decimales */
                margin: number;
                /** @description Unidades vendidas */
                units: number;
            }[];
            /** @description Categorías, de la que más vendió a la que menos */
            byCategory: {
                /** @description `null`: los productos sin categoría */
                categoryId: string | null;
                categoryName: string;
                /** @description Total vendido, en pesos colombianos (COP) */
                revenue: number;
                /** @description Costo, con el costo que cada producto tenía al venderse, en pesos colombianos (COP) */
                cost: number;
                /** @description Ganancia, en pesos colombianos (COP) */
                profit: number;
                /** @description Ganancia sobre lo vendido, en porcentaje con dos decimales */
                margin: number;
            }[];
            summary: {
                /** @description Promedio de los márgenes de los productos, en porcentaje con dos decimales */
                averageMargin: number;
                /** @description El de mayor margen; `null` si no hubo ventas */
                topMarginProduct: string | null;
                /** @description El que más vendió; `null` si no hubo ventas */
                topRevenueProduct: string | null;
            };
        };
        CreatePendingSaleRequest: {
            /**
             * Format: uuid
             * @description Vendedor activo a quien se atribuye la venta
             */
            sellerId: string;
            /** @description Cliente de la venta. Obligatorio a crédito; una venta pagada puede ir sin cliente */
            customerId?: string | null;
            /**
             * @description `PAID`: los pagos suman el total. `CREDIT`: exige `customerId` y `dueDate`; los pagos son el pago inicial
             * @enum {string}
             */
            status: "PAID" | "CREDIT";
            /** @description Vencimiento de la venta a crédito (AAAA-MM-DD) */
            dueDate?: string | null;
            notes?: string | null;
            items: {
                /** Format: uuid */
                productId: string;
                quantity: number;
                /** @description Solo el propietario cambia el precio; el administrador vende a precio de lista y otro precio es 403 */
                unitPrice?: number;
                /** @description Unidad de medida en que se vende la línea, si se quiere guardar */
                unitMeasureId?: string | null;
            }[];
            /** @default [] */
            payments: {
                /**
                 * Format: uuid
                 * @description Medio de pago activo; «Crédito» se rechaza
                 */
                paymentMethodId: string;
                amount: number;
                reference?: string | null;
            }[];
        };
        PendingSale: {
            id: string;
            /**
             * @description `PENDING` espera al propietario, `APPROVED` aprobada (`saleId` es la venta), `REJECTED` rechazada por el propietario, `CANCELLED` cancelada (`reason` dice por qué)
             * @enum {string}
             */
            status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
            /**
             * @description Cómo quedará la venta al aprobarla: pagada o a crédito
             * @enum {string}
             */
            saleStatus: "PAID" | "CREDIT";
            /** @description AAAA-MM-DD; solo a crédito */
            dueDate: string | null;
            notes: string | null;
            total: number;
            /** @description Turno de quien la pidió: al aprobarla, la venta se registra en él */
            shiftId: string;
            store: {
                id: string;
                name: string;
            };
            seller: {
                id: string;
                name: string;
            };
            customer: {
                id: string;
                name: string;
            } | null;
            /** @description Quién la pidió */
            requestedBy: {
                id: string;
                name: string;
            };
            /** @description ISO 8601 */
            requestedAt: string;
            /** @description Quién la aprobó, la rechazó o la canceló */
            resolvedBy: {
                id: string;
                name: string;
            } | null;
            /** @description ISO 8601 */
            resolvedAt: string | null;
            /** @description Motivo del rechazo o de la cancelación */
            reason: string | null;
            /** @description La venta registrada al aprobarla */
            saleId: string | null;
            items: {
                id: string;
                productId: string;
                productName: string;
                quantity: number;
                unitPrice: number;
                subtotal: number;
            }[];
            /** @description Pagos propuestos: no se cobran mientras espera */
            payments: {
                id: string;
                amount: number;
                reference: string | null;
                paymentMethod: {
                    id: string;
                    name: string;
                    /** @enum {string} */
                    type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                };
            }[];
            /** @description Lo que falta ahora por producto; vacío si ya no está pendiente */
            shortages: components["schemas"]["StockShortage"][];
        };
        PendingSaleCount: {
            /** @description Ventas que esperan al propietario */
            pending: number;
        };
        SalePaymentRequest: {
            /**
             * Format: uuid
             * @description Medio de pago activo; «Crédito» se rechaza
             */
            paymentMethodId: string;
            /** @description No puede superar el saldo por cobrar */
            amount: number;
            reference?: string | null;
            notes?: string | null;
        };
        UpdateSalePaymentRequest: {
            /** @description No puede superar el saldo por cobrar */
            amount?: number;
            reference?: string | null;
            notes?: string | null;
            /**
             * Format: date-time
             * @description Fecha en que se recibió el abono
             */
            paymentDate?: string;
        };
        CashMovement: {
            id: string;
            shiftId: string;
            /**
             * @description `WITHDRAWAL` retiro, `DEPOSIT` ingreso
             * @enum {string}
             */
            type: "WITHDRAWAL" | "DEPOSIT";
            amount: number;
            reason: string;
            /** @description Fecha y hora del registro (ISO 8601) */
            createdAt: string;
            createdBy: {
                id: string;
                name: string;
            };
        };
        ShiftMovementRequest: {
            /**
             * @description `WITHDRAWAL` retiro, `DEPOSIT` ingreso
             * @enum {string}
             */
            type: "WITHDRAWAL" | "DEPOSIT";
            amount: number;
            /** @description Por qué entra o sale el efectivo */
            reason: string;
        };
        ShiftSummary: {
            shiftId: string;
            /** @description Total de ingresos */
            deposits: number;
            /** @description Total de retiros */
            withdrawals: number;
            /** @description Ventas del turno, sin las anuladas */
            salesCount: number;
        };
        CurrentShiftSummary: {
            /** @description El del turno abierto de quien pregunta; `null` si no tiene */
            summary: components["schemas"]["ShiftSummary"] | null;
        };
        ShiftHistoryItem: {
            id: string;
            /**
             * @description `OPEN` abierto, `CLOSING` en cierre (contado, falta cerrarlo), `CLOSED` cerrado
             * @enum {string}
             */
            status: "OPEN" | "CLOSING" | "CLOSED";
            /** @description Fecha y hora de apertura (ISO 8601) */
            openedAt: string;
            /** @description Fecha y hora del cierre; `null` si no se ha cerrado */
            closedAt: string | null;
            /** @description Cierre forzado: lo cerró el propietario */
            forced: boolean;
            cashRegister: {
                id: string;
                name: string;
            };
            store: {
                id: string;
                name: string;
            };
            /** @description Responsable del turno */
            openedBy: {
                id: string;
                name: string;
            };
            /** @description El arqueo ya registrado de un turno en cierre, para cerrarlo sin volver a contar; `null` en los demás */
            count: {
                /** @description Efectivo contado: fijo desde que se registra */
                countedCash: number;
                /** @description Efectivo que debería haber en la caja */
                expectedCash: number;
                /** @description Descuadre: contado menos esperado */
                difference: number;
            } | null;
        };
        ClosedShift: {
            id: string;
            /**
             * @description `OPEN` abierto, `CLOSING` en cierre (contado, falta cerrarlo), `CLOSED` cerrado
             * @enum {string}
             */
            status: "OPEN" | "CLOSING" | "CLOSED";
            /** @description Fecha y hora de apertura (ISO 8601) */
            openedAt: string;
            /** @description Fecha y hora del cierre; `null` si no se ha cerrado */
            closedAt: string | null;
            /** @description Cierre forzado: lo cerró el propietario */
            forced: boolean;
            cashRegister: {
                id: string;
                name: string;
            };
            store: {
                id: string;
                name: string;
            };
            /** @description Responsable del turno */
            openedBy: {
                id: string;
                name: string;
            };
            /** @description Quién lo cerró: en un cierre forzado, el propietario */
            closedBy: {
                id: string;
                name: string;
            } | null;
            /** @description Efectivo contado al abrir */
            base: number;
            /** @description Lo contado en el cierre anterior de la caja; `null` si no tenía cierres */
            lastCountedCash: number | null;
            /** @description Diferencia de apertura: base menos el cierre anterior; `null` si la caja no tenía cierres */
            baseDifference: number | null;
            /** @description Base, más cobros en efectivo e ingresos, menos retiros y devoluciones */
            expectedCash: number;
            /** @description Efectivo contado al cerrar */
            countedCash: number;
            /** @description Descuadre: contado menos esperado; positivo es sobrante y negativo faltante */
            difference: number;
            closingNote: string | null;
        };
        ShiftReport: {
            shift: components["schemas"]["ClosedShift"];
            /** @description Número de ventas del turno, contando las anuladas después del cierre */
            salesCount: number;
            /** @description Cobros por medio de pago, por nombre */
            paymentTotals: {
                paymentMethodId: string;
                name: string;
                /**
                 * @description Solo `CASH` entra en el arqueo; los demás son informativos
                 * @enum {string}
                 */
                type: "CASH" | "CARD" | "TRANSFER" | "CREDIT" | "CHECK" | "OTHER";
                total: number;
            }[];
            /** @description Ventas anuladas del turno */
            cancelledSales: {
                id: string;
                saleNumber: string;
                total: number;
                cancelledAt: string | null;
                /** @description Anulada después del cierre: el turno la sigue contando */
                afterClose: boolean;
            }[];
            /** @description Retiros, ingresos y devoluciones del turno, del más antiguo al más reciente */
            movements: {
                id: string;
                /**
                 * @description `WITHDRAWAL` retiro, `DEPOSIT` ingreso, `REFUND` devolución
                 * @enum {string}
                 */
                type: "WITHDRAWAL" | "DEPOSIT" | "REFUND";
                /** @description Siempre positivo; el tipo dice si entra o sale */
                amount: number;
                reason: string;
                createdAt: string;
                createdBy: {
                    id: string;
                    name: string;
                };
            }[];
        };
        Shift: {
            id: string;
            /**
             * @description `OPEN` abierto, `CLOSING` en cierre (contado, falta cerrarlo), `CLOSED` cerrado
             * @enum {string}
             */
            status: "OPEN" | "CLOSING" | "CLOSED";
            /** @description Fecha y hora de apertura (ISO 8601) */
            openedAt: string;
            /** @description Efectivo contado al abrir */
            base: number;
            /** @description Lo contado en el último cierre de la caja al abrir, solo como referencia; `null` si no tenía cierres */
            lastCountedCash: number | null;
            /** @description Diferencia de apertura: base menos el último cierre; `null` si la caja no tenía cierres */
            baseDifference: number | null;
            cashRegister: {
                id: string;
                name: string;
            };
            store: {
                id: string;
                name: string;
            };
            /** @description Responsable del turno */
            openedBy: {
                id: string;
                name: string;
            };
            /** @description El arqueo; `null` mientras el turno está abierto: el esperado no se ve antes de contar */
            count: {
                /** @description Efectivo contado: fijo desde que se registra */
                countedCash: number;
                /** @description Efectivo que debería haber en la caja */
                expectedCash: number;
                /** @description Descuadre: contado menos esperado */
                difference: number;
            } | null;
        };
        ShiftCloseResult: {
            id: string;
            /**
             * @description `OPEN` abierto, `CLOSING` en cierre (contado, falta cerrarlo), `CLOSED` cerrado
             * @enum {string}
             */
            status: "OPEN" | "CLOSING" | "CLOSED";
            /** @description Fecha y hora de apertura (ISO 8601) */
            openedAt: string;
            /** @description Efectivo contado al abrir */
            base: number;
            /** @description Lo contado en el último cierre de la caja al abrir, solo como referencia; `null` si no tenía cierres */
            lastCountedCash: number | null;
            /** @description Diferencia de apertura: base menos el último cierre; `null` si la caja no tenía cierres */
            baseDifference: number | null;
            cashRegister: {
                id: string;
                name: string;
            };
            store: {
                id: string;
                name: string;
            };
            /** @description Responsable del turno */
            openedBy: {
                id: string;
                name: string;
            };
            /** @description El arqueo; `null` mientras el turno está abierto: el esperado no se ve antes de contar */
            count: {
                /** @description Efectivo contado: fijo desde que se registra */
                countedCash: number;
                /** @description Efectivo que debería haber en la caja */
                expectedCash: number;
                /** @description Descuadre: contado menos esperado */
                difference: number;
            } | null;
            /** @description Ventas pendientes de aprobación del turno que el cierre canceló («Turno cerrado sin aprobación») */
            cancelledPendingSales: number;
        };
        CurrentShift: {
            /** @description El turno abierto o en cierre de quien pregunta; `null` si no tiene */
            shift: components["schemas"]["Shift"] | null;
            /** @description Vendedor de la última venta del turno, para proponerlo en la siguiente; `null` sin ventas */
            lastSellerId: string | null;
            /** @description Retiros, ingresos y devoluciones del turno, del más antiguo al más reciente; vacío sin turno */
            movements: {
                id: string;
                /**
                 * @description `WITHDRAWAL` retiro, `DEPOSIT` ingreso, `REFUND` devolución
                 * @enum {string}
                 */
                type: "WITHDRAWAL" | "DEPOSIT" | "REFUND";
                /** @description Siempre positivo; el tipo dice si entra o sale */
                amount: number;
                reason: string;
                /** @description Fecha y hora del registro (ISO 8601) */
                createdAt: string;
                createdBy: {
                    id: string;
                    name: string;
                };
            }[];
        };
        UnclosedShiftList: {
            data: components["schemas"]["Shift"][];
        };
        ShiftOption: {
            id: string;
            name: string;
            store: {
                id: string;
                name: string;
            };
            /** @description Lo contado en el último cierre de la caja: referencia para contar la base, nunca la base */
            lastCountedCash: number | null;
            /** @description El turno abierto o en cierre de la caja; `null` si está libre */
            openShift: {
                id: string;
                openedAt: string;
                openedBy: {
                    id: string;
                    name: string;
                };
            } | null;
        };
        ShiftOptionList: {
            data: components["schemas"]["ShiftOption"][];
        };
        OpenShiftRequest: {
            /**
             * Format: uuid
             * @description Caja libre donde abrir
             */
            cashRegisterId: string;
            /** @description Efectivo contado en la caja; no se propone */
            base: number;
        };
        CountShiftRequest: {
            /** @description Efectivo contado en la caja, sin ver el esperado */
            countedCash: number;
        };
        CloseShiftRequest: {
            /** @description Obligatoria si el descuadre no es cero */
            note?: string | null;
        };
        ForceCloseShiftRequest: {
            /** @description Conteo del propietario: obligatorio si el turno está abierto, no se envía si está en cierre */
            countedCash?: number;
            /** @description Obligatoria si el descuadre no es cero */
            note?: string | null;
        };
        CreateCashRegisterRequest: {
            /**
             * Format: uuid
             * @description Tienda de la caja; después no cambia
             */
            storeId: string;
            name: string;
        };
        UpdateCashRegisterRequest: {
            name?: string;
            /** @description `false` la desactiva, `true` la reactiva */
            isActive?: boolean;
        };
        StockMovement: {
            id: string;
            /**
             * @description `IN` Entrada, `OUT` Salida, `ADJUSTMENT` Ajuste. En la interfaz se dice Entrada, Salida y Ajuste
             * @enum {string}
             */
            type: "IN" | "OUT" | "ADJUSTMENT";
            /** @description Unidades que entraron o salieron; en un Ajuste, las contadas */
            quantity: number;
            /** @description Stock del producto antes del movimiento */
            previousStock: number;
            /** @description Stock del producto después del movimiento */
            newStock: number;
            /** @description Motivo */
            reason: string | null;
            /** @description Referencia, como el número de una venta o de una compra */
            reference: string | null;
            /** @description Tienda donde ocurrió, si se indicó */
            storeId: string | null;
            /** @description Fecha y hora del registro (ISO 8601) */
            createdAt: string;
            product: {
                id: string;
                name: string;
                sku: string | null;
                /** @description URL absoluta de la imagen del producto; `null` sin imagen */
                imageUrl: string | null;
            };
            /** @description Quién lo registró */
            user: {
                id: string;
                name: string;
                email: string;
            } | null;
        };
        RecordedStockMovements: {
            /** @description Un movimiento por producto */
            movements: components["schemas"]["StockMovement"][];
        };
        StockEntryRequest: {
            items: {
                /** Format: uuid */
                productId: string;
                /** @description Unidades que entran */
                quantity: number;
            }[];
            /** @description Motivo, como «Llegó sin compra» o «Producto dañado» */
            reason?: string | null;
            /** @description Referencia libre */
            reference?: string | null;
            /** @description Tienda donde ocurre, opcional: el stock es de la organización */
            storeId?: string | null;
        };
        StockExitRequest: {
            items: {
                /** Format: uuid */
                productId: string;
                /** @description Unidades que salen */
                quantity: number;
            }[];
            /** @description Motivo, como «Llegó sin compra» o «Producto dañado» */
            reason?: string | null;
            /** @description Referencia libre */
            reference?: string | null;
            /** @description Tienda donde ocurre, opcional: el stock es de la organización */
            storeId?: string | null;
        };
        StockAdjustmentRequest: {
            items: {
                /** Format: uuid */
                productId: string;
                /** @description Unidades contadas: el stock queda en este número */
                quantity: number;
            }[];
            /** @description Motivo, como «Llegó sin compra» o «Producto dañado» */
            reason?: string | null;
            /** @description Referencia libre */
            reference?: string | null;
            /** @description Tienda donde ocurre, opcional: el stock es de la organización */
            storeId?: string | null;
        };
        StockMovementPage: {
            data: components["schemas"]["StockMovement"][];
            pageInfo: components["schemas"]["PageInfo"];
            /** @description Totales de lo filtrado, no solo de esta página */
            summary: {
                /** @description Cuántos movimientos cumplen los filtros, en todas las páginas */
                count: number;
            };
        };
        StockMovementDetail: {
            id: string;
            /**
             * @description `IN` Entrada, `OUT` Salida, `ADJUSTMENT` Ajuste. En la interfaz se dice Entrada, Salida y Ajuste
             * @enum {string}
             */
            type: "IN" | "OUT" | "ADJUSTMENT";
            /** @description Unidades que entraron o salieron; en un Ajuste, las contadas */
            quantity: number;
            /** @description Stock del producto antes del movimiento */
            previousStock: number;
            /** @description Stock del producto después del movimiento */
            newStock: number;
            /** @description Motivo */
            reason: string | null;
            /** @description Referencia, como el número de una venta o de una compra */
            reference: string | null;
            /** @description Tienda donde ocurrió, si se indicó */
            storeId: string | null;
            /** @description Fecha y hora del registro (ISO 8601) */
            createdAt: string;
            product: {
                id: string;
                name: string;
                sku: string | null;
                /** @description URL absoluta de la imagen del producto; `null` sin imagen */
                imageUrl: string | null;
            };
            /** @description Quién lo registró */
            user: {
                id: string;
                name: string;
                email: string;
            } | null;
            /** @description La venta o la compra que lo generó; `null` si se registró a mano */
            source: {
                /** @enum {string} */
                type: "sale" | "purchase";
                id: string;
                number: string;
            } | null;
            /** @description Si `DELETE` lo aceptaría */
            deletion: {
                allowed: boolean;
                /** @description Por qué no se puede eliminar; `null` si se puede */
                reason: string | null;
            };
        };
        DeletedStockMovement: {
            productId: string;
            /** @description Stock del producto tras revertir el movimiento */
            currentStock: number;
        };
        StoreDetail: {
            id: string;
            name: string;
            address: string;
            city: string | null;
            department: string | null;
            phone: string | null;
            isActive: boolean;
            description: string | null;
            /** @description Prefijo de los números de venta; no cambia después de crear la tienda */
            saleNumberPrefix: string;
            /** @description Consecutivo de la última venta de la tienda */
            lastSaleNumber: number;
        };
        StoreRemoved: {
            id: string;
        };
        CreateStoreRequest: {
            name: string;
            address: string;
            /** @description Opcional; vacío o `null` lo borra */
            description?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            city?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            department?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            phone?: string | null;
            /** @description Prefijo de los números de venta; si no llega o llega en blanco, se arma a partir del nombre */
            saleNumberPrefix?: string;
            /** @description Activa si no se envía */
            isActive?: boolean;
        };
        UpdateStoreRequest: {
            name?: string;
            address?: string;
            /** @description Opcional; vacío o `null` lo borra */
            description?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            city?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            department?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            phone?: string | null;
            /** @description `false` la desactiva, `true` la reactiva */
            isActive?: boolean;
        };
        Supplier: {
            id: string;
            name: string;
            contactName: string | null;
            email: string | null;
            phone: string | null;
            address: string | null;
            city: string | null;
            department: string | null;
            /** @description NIT o RUC */
            taxId: string | null;
            isActive: boolean;
            /** @description ISO 8601 */
            createdAt: string;
            /** @description ISO 8601 */
            updatedAt: string;
        };
        SupplierRemoved: {
            id: string;
        };
        CreateSupplierRequest: {
            name: string;
            /** @description Opcional; vacío o `null` lo borra */
            contactName?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            email?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            phone?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            address?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            city?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            department?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            taxId?: string | null;
            /** @description Activo si no se envía */
            isActive?: boolean;
        };
        UpdateSupplierRequest: {
            name?: string;
            /** @description Opcional; vacío o `null` lo borra */
            contactName?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            email?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            phone?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            address?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            city?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            department?: string | null;
            /** @description Opcional; vacío o `null` lo borra */
            taxId?: string | null;
            /** @description `false` lo desactiva, `true` lo reactiva */
            isActive?: boolean;
        };
        SupplierStatistics: {
            /** @description Cuántas compras tiene, sin las canceladas */
            totalPurchases: number;
            /** @description Suma del total de esas compras */
            totalSpent: number;
            /** @description Promedio por compra */
            averagePurchase: number;
            /** @description ISO 8601 */
            lastPurchaseDate: string | null;
        };
        SupplierPurchase: {
            id: string;
            purchaseNumber: string;
            /** @enum {string} */
            status: "PENDING" | "RECEIVED" | "CANCELLED";
            /** @description ISO 8601 */
            purchaseDate: string;
            total: number;
        };
        Member: {
            id: string;
            name: string;
            email: string;
            /**
             * @description `OWNER` propietario, `ADMIN` administrador de una tienda
             * @enum {string}
             */
            role: "OWNER" | "ADMIN";
            /**
             * @description `ACTIVE` con acceso, `INACTIVE` desactivada, `DELETED` dada de baja
             * @enum {string}
             */
            status: "ACTIVE" | "INACTIVE" | "DELETED";
            /** @description Si la persona confirmó su correo */
            emailVerified: boolean;
            /** @description Tienda asignada; `null` para el propietario o sin tienda */
            store: {
                id: string;
                name: string;
            } | null;
            /** @description Último ingreso (ISO 8601); `null` si nunca entró */
            lastLoginAt: string | null;
            /** @description Alta de la cuenta (ISO 8601) */
            createdAt: string;
            /** @description Último cambio de la cuenta (ISO 8601) */
            updatedAt: string;
            /** @description Último cambio de contraseña (ISO 8601); `null` si nunca cambió */
            passwordChangedAt: string | null;
        };
        UpdateMemberRequest: {
            name?: string;
            /** Format: email */
            email?: string;
            /** @description `false` la desactiva, `true` la reactiva */
            isActive?: boolean;
            /**
             * @description `OWNER` propietario, `ADMIN` administrador de una tienda
             * @enum {string}
             */
            role?: "OWNER" | "ADMIN";
            /** @description Tienda de la persona. `null` solo para un propietario: un administrador no puede quedar sin tienda (422) */
            storeId?: string | null;
        };
        ChangeMemberPasswordRequest: {
            /** @description La nueva contraseña, con la política del registro */
            password: string;
        };
        ProductPage: {
            data: components["schemas"]["ProductDetail"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        PaymentMethodPage: {
            data: components["schemas"]["PaymentMethod"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        SellerPage: {
            data: components["schemas"]["Seller"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        StorePage: {
            data: components["schemas"]["StoreDetail"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        CashRegisterPage: {
            data: components["schemas"]["CashRegister"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        CategoryPage: {
            data: components["schemas"]["Category"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        BrandPage: {
            data: components["schemas"]["Brand"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        UnitMeasurePage: {
            data: components["schemas"]["UnitMeasure"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        SupplierPage: {
            data: components["schemas"]["Supplier"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        SupplierPurchasePage: {
            data: components["schemas"]["SupplierPurchase"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        PurchasePage: {
            data: components["schemas"]["PurchaseSummary"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        SupplierBalancePage: {
            data: components["schemas"]["SupplierBalance"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        ExpenseCategoryPage: {
            data: components["schemas"]["ExpenseCategory"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        CustomerPage: {
            data: components["schemas"]["CustomerDetail"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        CustomerPurchasePage: {
            data: components["schemas"]["CustomerPurchase"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        ShiftPage: {
            data: components["schemas"]["ShiftHistoryItem"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        PendingSalePage: {
            data: components["schemas"]["PendingSale"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        MemberPage: {
            data: components["schemas"]["Member"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
        AuditLogPage: {
            data: components["schemas"]["AuditLogEntry"][];
            pageInfo: components["schemas"]["PageInfo"];
        };
    };
    responses: never;
    parameters: {
        /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
        Cursor: string;
        /** @description Cuántos elementos traer */
        Limit: number;
        /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
        IdempotencyKey: string;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    signInWithEmail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SignInRequest"];
            };
        };
        responses: {
            /** @description Sesión iniciada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SignInResponse"];
                };
            };
            /** @description Faltan datos o el correo no es válido */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthError"];
                };
            };
            /** @description Correo o contraseña incorrectos */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthError"];
                };
            };
            /** @description Origen no permitido */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthError"];
                };
            };
            /** @description Demasiados intentos */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthError"];
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    signOut: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La sesión quedó revocada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SignOutResponse"];
                };
            };
            /** @description Origen no permitido */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthError"];
                };
            };
            /** @description Demasiados intentos */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthError"];
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El proceso responde */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getReady: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La base de datos responde */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ready"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description La base de datos no responde */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Unavailable"];
                };
            };
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La persona de la sesión */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Me"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getMeAccess: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El acceso de la persona de la sesión */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeAccess"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getEmailConfirmation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La confirmación del correo de quien llama */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmailConfirmation"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    resendEmailConfirmation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El enlace salió */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmailConfirmation"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getNoticePreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Mis avisos en este negocio */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NoticePreferences"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateNoticePreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateNoticePreferencesRequest"];
            };
        };
        responses: {
            /** @description Mis avisos como quedaron */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NoticePreferences"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    previewNoticeUnsubscribe: {
        parameters: {
            query?: {
                /** @description El token firmado del enlace del correo */
                token?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El negocio del aviso */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NoticeUnsubscribe"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    applyNoticeUnsubscribe: {
        parameters: {
            query?: {
                /** @description El token firmado del enlace del correo */
                token?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ApplyNoticeUnsubscribeRequest"];
            };
        };
        responses: {
            /** @description El aviso quedó apagado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NoticeUnsubscribe"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    receiveEmailEvent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EmailEvent"];
            };
        };
        responses: {
            /** @description El aviso se recibió */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createOrganization: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOrganizationRequest"];
            };
        };
        responses: {
            /** @description La organización creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatedOrganization"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listProducts: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en nombre, descripción, SKU y código de barras, sin distinguir mayúsculas */
                search?: string;
                /** @description Qué productos traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca. Con `categoryId`, los que cumplen las dos */
                brandId?: string;
                /** @description Con `true`, solo los productos con Precio bajo el costo (activos, con costo mayor que 0 y precio menor que el costo), los que más pierden por unidad primero. Solo el propietario; al administrador le responde 403 */
                belowCost?: "true" | "false";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de productos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createProduct: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductRequest"];
            };
        };
        responses: {
            /** @description El producto creado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getProduct: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del producto */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El producto */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteProduct: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del producto */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Producto eliminado */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateProduct: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del producto */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProductRequest"];
            };
        };
        responses: {
            /** @description El producto como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    uploadImage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description JPG, PNG o WebP, reconocido por su contenido. Se guarda en WebP de 1600 px como máximo y menos de 400 KB
                     */
                    file: string;
                };
            };
        };
        responses: {
            /** @description La imagen guardada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ImageUpload"];
                };
            };
            /** @description Petición inválida */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Falta la longitud */
            411: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Petición demasiado grande */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Formato no admitido */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getImage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Clave de la imagen, con sus `/`: `<organización>/products/<uuid>.webp` */
                key: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La imagen, con caché inmutable */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/webp": string;
                };
            };
            /** @description La copia que ya tiene el cliente sigue valiendo (`If-None-Match`) */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    discardImage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Clave de la imagen, con sus `/`: `<organización>/products/<uuid>.webp` */
                key: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La imagen ya no está guardada sin uso */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listPaymentMethods: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de medios de pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentMethodPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createPaymentMethod: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PaymentMethodRequest"];
            };
        };
        responses: {
            /** @description El método de pago creado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentMethod"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getOwnSeller: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El vendedor propio */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Seller"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listSellers: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de vendedores */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SellerPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createSeller: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SellerRequest"];
            };
        };
        responses: {
            /** @description El vendedor creado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Seller"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listStores: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
                /** @description Con `true`, el propietario recibe también las tiendas eliminadas, para filtrar datos viejos. El administrador no las recibe */
                includeDeleted?: "true" | "false";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de tiendas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StorePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createStore: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateStoreRequest"];
            };
        };
        responses: {
            /** @description La tienda creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoreDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listCashRegisters: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado, también para el administrador dentro de su tienda */
                status?: "active" | "inactive" | "all";
                /** @description Solo las cajas de esta tienda. El administrador siempre recibe las de su tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de cajas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashRegisterPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createCashRegister: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCashRegisterRequest"];
            };
        };
        responses: {
            /** @description La caja creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashRegister"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listCategories: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de categorías */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createCategory: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CategoryRequest"];
            };
        };
        responses: {
            /** @description La categoría creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Category"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listBrands: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de marcas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createBrand: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BrandRequest"];
            };
        };
        responses: {
            /** @description La marca creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Brand"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listUnitMeasures: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en el nombre, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de unidades de medida */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnitMeasurePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createUnitMeasure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UnitMeasureRequest"];
            };
        };
        responses: {
            /** @description La unidad de medida creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnitMeasure"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la categoría */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La categoría eliminada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la categoría */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCategoryRequest"];
            };
        };
        responses: {
            /** @description La categoría como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Category"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteBrand: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la marca */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La marca eliminada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrandRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateBrand: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la marca */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateBrandRequest"];
            };
        };
        responses: {
            /** @description La marca como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Brand"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deletePaymentMethod: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del método de pago */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El método de pago eliminado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentMethodRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updatePaymentMethod: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del método de pago */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePaymentMethodRequest"];
            };
        };
        responses: {
            /** @description El método de pago como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentMethod"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteSeller: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del vendedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El vendedor eliminado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SellerRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateSeller: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del vendedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSellerRequest"];
            };
        };
        responses: {
            /** @description El vendedor como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Seller"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteUnitMeasure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la unidad de medida */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La unidad de medida eliminada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnitMeasureRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateUnitMeasure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la unidad de medida */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateUnitMeasureRequest"];
            };
        };
        responses: {
            /** @description La unidad de medida como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnitMeasure"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getStore: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la tienda */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La tienda */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoreDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteStore: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la tienda */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La tienda eliminada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoreRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateStore: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la tienda */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateStoreRequest"];
            };
        };
        responses: {
            /** @description La tienda como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoreDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateCashRegister: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la caja */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCashRegisterRequest"];
            };
        };
        responses: {
            /** @description La caja como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashRegister"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listSuppliers: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en nombre, contacto, correo, teléfono y NIT, sin distinguir mayúsculas */
                search?: string;
                /** @description Cuáles traer según su estado */
                status?: "active" | "inactive" | "all";
                /** @description Solo los de esa ciudad, con el nombre exacto */
                city?: string;
                /** @description Solo los de ese departamento, con el nombre exacto */
                department?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de proveedores */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createSupplier: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSupplierRequest"];
            };
        };
        responses: {
            /** @description El proveedor creado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Supplier"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteSupplier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El proveedor eliminado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateSupplier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSupplierRequest"];
            };
        };
        responses: {
            /** @description El proveedor como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Supplier"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSupplierStatistics: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Sus cifras */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierStatistics"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listSupplierPurchases: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de compras */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierPurchasePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listStockMovements: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Número de página, desde 1, para saltar a una página sin recorrer las anteriores; no se combina con `cursor` */
                page?: number;
                /** @description Solo los de este producto */
                productId?: string;
                /** @description Solo los de este tipo */
                type?: "IN" | "OUT" | "ADJUSTMENT";
                /** @description Solo los que registró esta persona */
                userId?: string;
                /** @description Texto en el motivo, la referencia o el nombre del producto, sin distinguir mayúsculas */
                search?: string;
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from?: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de movimientos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StockMovementPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getStockMovement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del movimiento */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El movimiento */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StockMovementDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteStockMovement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del movimiento */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El stock del producto como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeletedStockMovement"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordStockEntry: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StockEntryRequest"];
            };
        };
        responses: {
            /** @description Los movimientos registrados */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecordedStockMovements"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordStockExit: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StockExitRequest"];
            };
        };
        responses: {
            /** @description Los movimientos registrados */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecordedStockMovements"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordStockAdjustment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StockAdjustmentRequest"];
            };
        };
        responses: {
            /** @description Los movimientos registrados */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecordedStockMovements"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listPurchases: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Sin él, solo las compras (`PURCHASE`); con `OPENING_BALANCE`, solo los saldos iniciales */
                kind?: "PURCHASE" | "OPENING_BALANCE";
                /** @description `PENDING` pendiente, `RECEIVED` recibida, `CANCELLED` cancelada */
                status?: "PENDING" | "RECEIVED" | "CANCELLED";
                /** @description Solo las recibidas con este estado de pago: `PAID` pagadas, `OWING` con saldo, `NO_PAYMENT_DATA` sin datos de pago */
                paymentStatus?: "PAID" | "OWING" | "NO_PAYMENT_DATA";
                /** @description Con `true`, solo las que tienen alguna cuota vencida; con `false`, solo las que no */
                overdue?: "true" | "false";
                /** @description Solo las de este proveedor */
                supplierId?: string;
                /** @description Desde este día de compra, incluido (AAAA-MM-DD, hora de Colombia) */
                from?: string;
                /** @description Hasta este día de compra, incluido (AAAA-MM-DD, hora de Colombia) */
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de compras */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchasePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createPurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePurchaseRequest"];
            };
        };
        responses: {
            /** @description La compra creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getPurchase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La compra */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    receivePurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ReceivePurchaseRequest"];
            };
        };
        responses: {
            /** @description La compra recibida */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReceivedPurchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    cancelPurchase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelPurchaseRequest"];
            };
        };
        responses: {
            /** @description La compra cancelada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordPurchasePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordSupplierPaymentRequest"];
            };
        };
        responses: {
            /** @description El pago y la compra con su saldo nuevo */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierPaymentResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deletePurchasePayment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La compra con su saldo nuevo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updatePurchasePayment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSupplierPaymentRequest"];
            };
        };
        responses: {
            /** @description El pago y la compra con su saldo nuevo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierPaymentResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordPurchaseDiscount: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordSupplierDiscountRequest"];
            };
        };
        responses: {
            /** @description La rebaja y la compra con su saldo nuevo */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierDiscountResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deletePurchaseDiscount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
                /** @description Identificador de la rebaja */
                discountId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La compra con su saldo nuevo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updatePurchaseDiscount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
                /** @description Identificador de la rebaja */
                discountId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSupplierDiscountRequest"];
            };
        };
        responses: {
            /** @description La rebaja y la compra con su saldo nuevo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierDiscountResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    setPurchasePaymentPlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetPaymentPlanRequest"];
            };
        };
        responses: {
            /** @description La compra con su plan y sus cuotas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    removePurchasePaymentPlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La compra sin plan */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createOpeningBalance: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateOpeningBalanceRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial, con su saldo por pagar */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteOpeningBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El saldo inicial borrado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OpeningBalanceRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateOpeningBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateOpeningBalanceRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    markPurchaseStillOwed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La compra con su saldo por pagar */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    undoPurchaseStillOwed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La compra otra vez sin datos de pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    uploadPaymentReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description JPG, PNG o WebP, reconocido por su contenido. Se guarda en WebP de 1600 px como máximo y menos de 400 KB
                     */
                    file: string;
                };
            };
        };
        responses: {
            /** @description La foto guardada, todavía sin pago */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentReceiptUpload"];
                };
            };
            /** @description Petición inválida */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Falta la longitud */
            411: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Petición demasiado grande */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Formato no admitido */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getPaymentReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del soporte */
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La foto, que no se guarda en ninguna caché */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/webp": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Servicio no disponible */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    attachPaymentReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra o del saldo inicial */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttachPaymentReceipt"];
            };
        };
        responses: {
            /** @description La foto ya estaba en el pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentReceipts"];
                };
            };
            /** @description La foto quedó en el pago */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentReceipts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    removePaymentReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la compra o del saldo inicial */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
                /** @description Identificador del soporte */
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los soportes que le quedan al pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentReceipts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getAccountsPayable: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El resumen */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AccountsPayableSummary"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listAccountsPayableSuppliers: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de proveedores */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalancePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSupplierAccount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La ficha */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierAccount"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    previewSupplierPayment: {
        parameters: {
            query: {
                /** @description Monto del pago en COP; no puede pasar del saldo del proveedor */
                amount: number;
                /** @description Día del pago (AAAA-MM-DD, Colombia); sin él, hoy. Decide qué cuotas cubre: uno anterior a la primera cuota recorta las últimas. No puede ser futuro */
                paymentDate?: string;
            };
            header?: never;
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reparto */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaymentAllocation"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordSplitSupplierPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del proveedor */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordSplitSupplierPaymentRequest"];
            };
        };
        responses: {
            /** @description Los pagos y el saldo nuevo del proveedor */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitSupplierPayment"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getAccountsReceivable: {
        parameters: {
            query?: {
                /** @description Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda */
                storeId?: string;
                /** @description Busca el cliente por nombre, documento o teléfono, sin distinguir mayúsculas ni tildes; los números se comparan sin espacios ni signos. Solo filtra las filas: el resumen no cambia */
                search?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las cuentas por cobrar */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AccountsReceivable"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getWrittenOffReceivables: {
        parameters: {
            query?: {
                /** @description Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda */
                storeId?: string;
                /** @description Busca el cliente por nombre, documento o teléfono, sin distinguir mayúsculas ni tildes; los números se comparan sin espacios ni signos. Solo filtra las filas: el resumen no cambia */
                search?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los saldos perdidos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WrittenOffReceivables"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerAccount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La cuenta del cliente */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerAccount"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getWithoutCustomerAccount: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La cuenta «Sin cliente» */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerAccount"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    previewCustomerPayment: {
        parameters: {
            query: {
                /** @description Lo que entregó el cliente, en COP */
                amount: number;
            };
            header?: never;
            path: {
                /** @description Id del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reparto */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerPaymentAllocation"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordSplitCustomerPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Id del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SplitCustomerPaymentRequest"];
            };
        };
        responses: {
            /** @description Los abonos y lo que sigue debiendo el cliente */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SplitCustomerPayment"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createCustomerOpeningBalance: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCustomerOpeningBalanceRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial anotado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerOpeningBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El saldo inicial */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteCustomerOpeningBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El saldo inicial borrado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalanceRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateCustomerOpeningBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCustomerOpeningBalanceRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCollectionMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El mensaje y sus advertencias */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CollectionMessage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordCollectionMessageOpened: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Registrado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CollectionMessageOpened"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    writeOffCustomerOpeningBalance: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Id del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WriteOffRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial perdido */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    undoCustomerOpeningBalanceWriteOff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Id del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El saldo inicial otra vez por cobrar */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    addCustomerOpeningBalancePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Id del saldo inicial */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CustomerOpeningBalancePaymentRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial con el abono */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteCustomerOpeningBalancePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Id del saldo inicial */
                id: string;
                /** @description Id del abono */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El saldo inicial sin el abono */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateCustomerOpeningBalancePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Id del saldo inicial */
                id: string;
                /** @description Id del abono */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCustomerOpeningBalancePaymentRequest"];
            };
        };
        responses: {
            /** @description El saldo inicial con el abono corregido */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listExpenses: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Desde este día del gasto, incluido (AAAA-MM-DD, hora de Colombia) */
                from?: string;
                /** @description Hasta este día del gasto, incluido (AAAA-MM-DD, hora de Colombia) */
                to?: string;
                /** @description Solo los de esta categoría de gasto */
                categoryId?: string;
                /** @description Solo los de esta tienda; `none` trae solo los de todo el negocio, los que no tienen tienda */
                storeId?: string | "none";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de gastos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExpensePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordExpense: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordExpenseRequest"];
            };
        };
        responses: {
            /** @description El gasto registrado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Expense"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteExpense: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del gasto */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El gasto borrado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExpenseRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateExpense: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del gasto */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateExpenseRequest"];
            };
        };
        responses: {
            /** @description El gasto como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Expense"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listExpenseCategories: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Cuáles traer según su estado */
                status?: "active" | "inactive" | "all";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de categorías de gasto */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExpenseCategoryPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createExpenseCategory: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExpenseCategoryRequest"];
            };
        };
        responses: {
            /** @description La categoría creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExpenseCategory"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteExpenseCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la categoría de gasto */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La categoría borrada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExpenseCategoryRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateExpenseCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la categoría de gasto */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateExpenseCategoryRequest"];
            };
        };
        responses: {
            /** @description La categoría como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExpenseCategory"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportLoans: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de préstamos: una hoja con los préstamos y otra con sus pagos, abonos y rebajas, con las mismas cifras de la pantalla */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportAccountsReceivable: {
        parameters: {
            query?: {
                /** @description Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de cuentas por cobrar: una fila por venta o saldo inicial con saldo y una fila Total, con las mismas cifras de la pantalla */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportWrittenOffReceivables: {
        parameters: {
            query?: {
                /** @description Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de saldos perdidos: una fila por venta o saldo inicial perdido, con cliente, fecha, motivo, lo perdido y lo recuperado, y una fila Total, con las mismas cifras de la pantalla */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listLoans: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los préstamos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanList"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordLoan: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordLoanRequest"];
            };
        };
        responses: {
            /** @description El préstamo registrado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Loan"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getLoansSummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El resumen */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoansSummary"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    suggestLenders: {
        parameters: {
            query?: {
                /** @description Parte del nombre, sin importar tildes ni mayúsculas */
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las sugerencias */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LenderSuggestions"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getLoan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El préstamo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteLoan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El préstamo borrado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateLoan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateLoanRequest"];
            };
        };
        responses: {
            /** @description El préstamo como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Loan"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    setLoanPlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoanPlanRequest"];
            };
        };
        responses: {
            /** @description El préstamo con su plan */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Loan"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    removeLoanPlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El préstamo sin plan */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Loan"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordLoanPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordLoanPaymentRequest"];
            };
        };
        responses: {
            /** @description El pago y el préstamo */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanPaymentResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteLoanPayment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["UndoLoanAdjustmentRequest"];
            };
        };
        responses: {
            /** @description El préstamo como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanPaymentRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateLoanPayment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateLoanPaymentRequest"];
            };
        };
        responses: {
            /** @description El pago y el préstamo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanPaymentResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordLoanPrepayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordLoanPrepaymentRequest"];
            };
        };
        responses: {
            /** @description El abono y el préstamo */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanPaymentResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordLoanDiscount: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordLoanDiscountRequest"];
            };
        };
        responses: {
            /** @description La rebaja y el préstamo */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanDiscountResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteLoanDiscount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
                /** @description Identificador de la rebaja */
                discountId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["UndoLoanAdjustmentRequest"];
            };
        };
        responses: {
            /** @description El préstamo como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanPaymentRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    attachLoanReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttachLoanReceipt"];
            };
        };
        responses: {
            /** @description La foto ya estaba en el préstamo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanReceipts"];
                };
            };
            /** @description La foto quedó en el préstamo */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanReceipts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    removeLoanReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
                /** @description Identificador del soporte */
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los soportes que le quedan al préstamo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanReceipts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    attachLoanPaymentReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttachLoanReceipt"];
            };
        };
        responses: {
            /** @description La foto ya estaba en el pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanReceipts"];
                };
            };
            /** @description La foto quedó en el pago */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanReceipts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    removeLoanPaymentReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del préstamo */
                id: string;
                /** @description Identificador del pago */
                paymentId: string;
                /** @description Identificador del soporte */
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los soportes que le quedan al pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoanReceipts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getBusinessConfig: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La configuración */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessConfig"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createBusinessSetting: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateBusinessSettingRequest"];
            };
        };
        responses: {
            /** @description La clave creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessSetting"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateBusinessSetting: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Clave de la configuración; `business_type` se rechaza */
                key: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateBusinessSettingRequest"];
            };
        };
        responses: {
            /** @description La clave como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BusinessSetting"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listCustomers: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en nombre, apellido, documento, teléfono y correo, sin distinguir mayúsculas; cada palabra debe coincidir */
                search?: string;
                /** @description Qué clientes traer según su estado. El administrador siempre recibe solo los activos */
                status?: "active" | "inactive" | "all";
                /** @description Solo los de esa ciudad, con el nombre exacto */
                city?: string;
                /** @description Solo los de ese departamento, con el nombre exacto */
                department?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de clientes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createCustomer: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCustomerRequest"];
            };
        };
        responses: {
            /** @description El cliente creado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El cliente */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteCustomer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El cliente eliminado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateCustomer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCustomerRequest"];
            };
        };
        responses: {
            /** @description El cliente como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Lo que debe */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerBalance"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerStatistics: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Sus cifras */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerStatistics"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listCustomerPurchases: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de ventas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerPurchasePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerCreditWarning: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del cliente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Lo vencido y lo perdido */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreditWarning"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCurrentShift: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El turno sin cerrar, o `null` */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CurrentShift"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listUnclosedShifts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los turnos sin cerrar */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnclosedShiftList"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listShiftOptions: {
        parameters: {
            query?: {
                /** @description Solo las cajas de esta tienda. El administrador siempre recibe las de su tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las cajas, por tienda y nombre */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftOptionList"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listShifts: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Solo los turnos abiertos ese día (AAAA-MM-DD, hora de Colombia) */
                date?: string;
                /** @description Solo los turnos de esta caja */
                cashRegisterId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de turnos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    openShift: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OpenShiftRequest"];
            };
        };
        responses: {
            /** @description El turno abierto */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shift"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    countShift: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del turno */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CountShiftRequest"];
            };
        };
        responses: {
            /** @description El turno en cierre, con su arqueo */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shift"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    closeShift: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del turno */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CloseShiftRequest"];
            };
        };
        responses: {
            /** @description El turno cerrado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftCloseResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    forceCloseShift: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador del turno */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ForceCloseShiftRequest"];
            };
        };
        responses: {
            /** @description El turno cerrado, marcado como forzado */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftCloseResult"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCurrentShiftSummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El resumen, o `null` sin turno abierto */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CurrentShiftSummary"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordShiftMovement: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Turno abierto de quien pregunta */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShiftMovementRequest"];
            };
        };
        responses: {
            /** @description El movimiento registrado */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashMovement"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getShiftReport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del turno */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShiftReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listSales: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from?: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to?: string;
                /** @description `PAID` pagadas, `CREDIT` a crédito (incluye las vencidas), `OVERDUE` vencidas, `CANCELLED` anuladas */
                status?: "PAID" | "CREDIT" | "OVERDUE" | "CANCELLED";
                /** @description Solo las de esta tienda; el administrador solo puede pedir la suya */
                storeId?: string;
                /** @description Solo las de este cliente */
                customerId?: string;
                /** @description Busca en el número de la venta, las notas y el nombre o correo del cliente, sin distinguir mayúsculas */
                search?: string;
                /** @description Total desde este monto, incluido */
                minTotal?: number;
                /** @description Total hasta este monto, incluido */
                maxTotal?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de ventas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateSaleRequest"];
            };
        };
        responses: {
            /** @description La venta registrada, con su número */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSale: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la venta */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    cancelSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelSaleRequest"];
            };
        };
        responses: {
            /** @description La venta, ya anulada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    writeOffSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WriteOffRequest"];
            };
        };
        responses: {
            /** @description La venta con su saldo perdido */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    undoSaleWriteOff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la venta */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta otra vez por cobrar */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    addSalePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SalePaymentRequest"];
            };
        };
        responses: {
            /** @description La venta con el abono */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteSalePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta */
                id: string;
                /** @description Identificador del abono */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta sin el abono */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateSalePayment: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta */
                id: string;
                /** @description Identificador del abono */
                paymentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSalePaymentRequest"];
            };
        };
        responses: {
            /** @description La venta con el abono corregido */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Sale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listPendingSales: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Solo las de este estado */
                status?: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de ventas pendientes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSalePage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createPendingSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePendingSaleRequest"];
            };
        };
        responses: {
            /** @description La venta pendiente, con lo que falta */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    countPendingSales: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Cuántas esperan */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSaleCount"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getPendingSale: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la venta pendiente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta pendiente */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    withdrawPendingSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta pendiente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta pendiente, ya cancelada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    approvePendingSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta pendiente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta pendiente, aprobada; `saleId` es la venta */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    rejectPendingSale: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Identificador de la venta pendiente */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La venta pendiente, rechazada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PendingSale"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listAssistantConnections: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las conexiones propias */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssistantConnectionList"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    disconnectAssistant: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                /** @description Conexión propia */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La conexión quitada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssistantConnectionRemoved"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listMembers: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Busca en nombre y correo, sin distinguir mayúsculas */
                search?: string;
                /** @description `OWNER` propietario, `ADMIN` administrador de una tienda */
                role?: "OWNER" | "ADMIN";
                /** @description Solo los asignados a esta tienda */
                storeId?: string;
                /** @description Sin él, las activas y las desactivadas; `deleted`, las dadas de baja */
                status?: "active" | "inactive" | "deleted";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de personas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MemberPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la persona */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La persona */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    removeMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la persona */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La persona dada de baja */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la persona */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMemberRequest"];
            };
        };
        responses: {
            /** @description La persona como quedó */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    changeMemberPassword: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la persona */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangeMemberPasswordRequest"];
            };
        };
        responses: {
            /** @description Contraseña cambiada, sesiones cerradas y asistentes desconectados */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    restoreMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la persona */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La persona restaurada */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listAuditLogs: {
        parameters: {
            query?: {
                /** @description `pageInfo.nextCursor` de la página anterior; sin él, la primera */
                cursor?: components["parameters"]["Cursor"];
                /** @description Cuántos elementos traer */
                limit?: components["parameters"]["Limit"];
                /** @description Solo esta acción */
                event?: "auth.login" | "auth.logout" | "auth.login_failed" | "report.exported" | "invitation.created" | "invitation.cancelled" | "invitation.accepted" | "user.role_changed" | "user.password_changed" | "user.removed" | "user.restored" | "user.email_verified" | "sale.created" | "sale.updated" | "sale.cancelled" | "sale.discount_applied" | "sale.price_raised" | "sale.approval_requested" | "sale.approval_withdrawn" | "sale.approval_cancelled" | "sale.approval_approved" | "sale.approval_rejected" | "customer_collection.opened" | "sale_payment.created" | "sale_payment.updated" | "sale_payment.deleted" | "customer_opening_balance.created" | "customer_opening_balance.updated" | "customer_opening_balance.deleted" | "sale.written_off" | "sale.write_off_undone" | "customer_opening_balance.written_off" | "customer_opening_balance.write_off_undone" | "shift.opened" | "shift.counted" | "shift.closed" | "cash_movement.created" | "stock.adjusted" | "purchase.received" | "purchase.cancelled" | "product.price_changed" | "product.created" | "product.updated" | "product.deleted" | "category.created" | "category.updated" | "category.deleted" | "brand.created" | "brand.updated" | "brand.deleted" | "unit_measure.created" | "unit_measure.updated" | "unit_measure.deleted" | "payment_method.created" | "payment_method.updated" | "payment_method.deleted" | "seller.created" | "seller.updated" | "seller.deleted" | "customer.created" | "customer.updated" | "customer.deleted" | "supplier.created" | "supplier.updated" | "supplier.deleted" | "purchase.created" | "supplier_payment.created" | "supplier_payment.updated" | "supplier_payment.deleted" | "supplier_payment.receipt_added" | "supplier_payment.receipt_removed" | "supplier_discount.created" | "supplier_discount.updated" | "supplier_discount.deleted" | "payment_plan.created" | "payment_plan.updated" | "payment_plan.removed" | "opening_balance.created" | "opening_balance.updated" | "opening_balance.deleted" | "purchase.still_owed" | "purchase.still_owed_undone" | "stock_movement.created" | "stock_movement.deleted" | "store.created" | "store.updated" | "store.deleted" | "cash_register.created" | "cash_register.updated" | "business_setting.created" | "business_setting.updated" | "organization.created" | "user.updated" | "notice_preference.updated" | "assistant_connection.deleted" | "expense.created" | "expense.updated" | "expense.deleted" | "expense_category.created" | "expense_category.updated" | "expense_category.deleted" | "loan.created" | "loan.updated" | "loan.deleted" | "loan.receipt_added" | "loan.receipt_removed" | "loan_plan.created" | "loan_plan.updated" | "loan_plan.removed" | "loan_payment.created" | "loan_payment.updated" | "loan_payment.deleted" | "loan_payment.receipt_added" | "loan_payment.receipt_removed" | "loan_plan.replaced" | "loan_plan.restored" | "loan_prepayment.created" | "loan_prepayment.updated" | "loan_prepayment.deleted" | "loan_discount.created" | "loan_discount.deleted" | "assistant.sale_created" | "assistant.payment_added" | "assistant.shift_opened" | "assistant.cash_movement_recorded";
                /** @description Solo este tema (sobre qué), también en los registros anteriores a los temas */
                theme?: "SALES" | "CASH" | "INVENTORY" | "PURCHASES" | "EXPENSES" | "CATALOG" | "USERS" | "BUSINESS";
                /** @description Solo lo que hizo esta persona */
                userId?: string;
                /** @description Solo lo hecho por este canal; `ASSISTANT` es lo que hizo un asistente */
                channel?: "WEB" | "APP" | "ASSISTANT";
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from?: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Una página de la Bitácora */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditLogPage"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getAuditLog: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador del registro */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El registro con su detalle */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditLogDetail"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSalesReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
                /** @description Cómo agrupar las filas: por día (por defecto), semana (de lunes a domingo), mes o año */
                period?: "day" | "week" | "month" | "year";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSalesByProductReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesByProductReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSalesByCategoryReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
                /** @description Solo esta categoría */
                categoryId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesByCategoryReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSalesByPaymentMethodReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
                /** @description Solo este medio de pago */
                paymentMethodId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesByPaymentMethodReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getSalesBySellerReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesBySellerReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getDashboardKpis: {
        parameters: {
            query?: {
                /** @description Solo esta tienda (sin él, todas). El administrador siempre recibe la suya, pida lo que pida */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los indicadores */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DashboardKpis"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getDashboardSalesByPeriod: {
        parameters: {
            query?: {
                /** @description Solo esta tienda (sin él, todas). El administrador siempre recibe la suya, pida lo que pida */
                storeId?: string;
                /** @description `day`: las últimas 24 horas, por hora. `week` (por defecto) y `month`: hoy y los 7 o 30 días anteriores, por día. `year`: este mes y los 12 anteriores, por mes */
                period?: "day" | "week" | "month" | "year";
                /** @description El gráfico termina este día (AAAA-MM-DD, hora de Colombia). Por defecto, hoy */
                date?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las ventas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DashboardSalesByPeriod"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getDashboardTopProducts: {
        parameters: {
            query?: {
                /** @description Solo esta tienda (sin él, todas). El administrador siempre recibe la suya, pida lo que pida */
                storeId?: string;
                /** @description Hoy, o hoy y los 7 (por defecto), 30 o 365 días anteriores */
                period?: "today" | "week" | "month" | "year";
                /** @description Cuántos productos (10 por defecto) */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Los productos */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DashboardTopProducts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getDashboardCashStatus: {
        parameters: {
            query?: {
                /** @description Solo esta tienda (sin él, todas). El administrador siempre recibe la suya, pida lo que pida */
                storeId?: string;
                /** @description Lo cobrado este día (AAAA-MM-DD, hora de Colombia). Por defecto, hoy */
                date?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La caja del día */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DashboardCashStatus"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getDashboardStockAlerts: {
        parameters: {
            query?: {
                /** @description Solo esta tienda (sin él, todas). El administrador siempre recibe la suya, pida lo que pida */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las alertas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DashboardStockAlerts"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCashFlowReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashFlowReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getProfitLossReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProfitLossReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getProfitabilityReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProfitabilityReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getStockStatusReport: {
        parameters: {
            query?: {
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca */
                brandId?: string;
                /** @description Solo este producto */
                productId?: string;
                /** @description `true`: solo los productos con stock bajo o agotados */
                lowStock?: "true" | "false";
                /** @description `true`: solo los agotados */
                outOfStock?: "true" | "false";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StockStatusReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getInventoryValuationReport: {
        parameters: {
            query?: {
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca */
                brandId?: string;
                /** @description Solo este producto */
                productId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InventoryValuationReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getInventoryRotationReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca */
                brandId?: string;
                /** @description Solo este producto */
                productId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InventoryRotationReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getStockMovementsReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo los movimientos de esta tienda */
                storeId?: string;
                /** @description Solo este producto */
                productId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StockMovementsReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerSummaryReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerSummaryReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getTopCustomersReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TopCustomersReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerSegmentsReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerSegmentsReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerRetentionReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerRetentionReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerActivityReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerActivityReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getCustomerCohortReport: {
        parameters: {
            query?: {
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El reporte */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerCohortsReport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    recordReportExport: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nuevo por cada intento de la operación; un reintento envía el mismo. Con la misma clave y el mismo cuerpo se repite la respuesta guardada sin repetir la operación; con otro cuerpo, 422. Cuenta 24 horas, por organización y persona */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReportExportRequest"];
            };
        };
        responses: {
            /** @description La exportación quedó registrada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportExport"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listInvitations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Las invitaciones pendientes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationList"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvitationRequest"];
            };
        };
        responses: {
            /** @description La invitación creada */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Invitation"];
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Conflicto */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    previewInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la invitación */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description La invitación vigente */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationPreview"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    cancelInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Identificador de la invitación */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Invitación cancelada */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportSalesDetailedReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
                /** @description Cómo agrupar las filas: por día (por defecto), semana (de lunes a domingo), mes o año */
                period?: "day" | "week" | "month" | "year";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de ventas detalladas */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportSalesByProductReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de ventas por producto */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportSalesByCategoryReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
                /** @description Solo esta categoría */
                categoryId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de ventas por categoría */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportSalesByPaymentMethodReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
                /** @description Solo este medio de pago */
                paymentMethodId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de ventas por método de pago */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportSalesBySellerReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de ventas por vendedor */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportCashFlowReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de entradas y salidas de dinero */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportProfitLossReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de estado de resultados */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportProfitabilityReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las ventas de esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de rentabilidad */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportStockStatusReport: {
        parameters: {
            query?: {
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca */
                brandId?: string;
                /** @description Solo este producto */
                productId?: string;
                /** @description `true`: solo los productos con stock bajo o agotados */
                lowStock?: "true" | "false";
                /** @description `true`: solo los agotados */
                outOfStock?: "true" | "false";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de estado del inventario */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportInventoryValuationReport: {
        parameters: {
            query?: {
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca */
                brandId?: string;
                /** @description Solo este producto */
                productId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de valorización del inventario */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportInventoryRotationReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo los productos de esta categoría */
                categoryId?: string;
                /** @description Solo los productos de esta marca */
                brandId?: string;
                /** @description Solo este producto */
                productId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de rotación del inventario */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportStockMovementsReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo los movimientos de esta tienda */
                storeId?: string;
                /** @description Solo este producto */
                productId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de movimientos de inventario */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportTopCustomersReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de mejores clientes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportCustomerSegmentsReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de segmentos de clientes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportCustomerRetentionReport: {
        parameters: {
            query: {
                /** @description Desde este día, incluido (AAAA-MM-DD, hora de Colombia) */
                from: string;
                /** @description Hasta este día, incluido (AAAA-MM-DD, hora de Colombia) */
                to: string;
                /** @description Solo las compras en esta tienda */
                storeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de retención de clientes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Datos inválidos */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    exportAccountsPayable: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description El archivo .xlsx de cuentas por pagar: una fila por compra o saldo inicial con saldo, con las mismas cifras de la pantalla */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            /** @description No autenticado */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Acción no autorizada */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description No encontrado */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Demasiadas peticiones */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Error interno */
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
}

export type AccountsPayableNext = components['schemas']['AccountsPayableNext'];
export type AccountsPayableSummary = components['schemas']['AccountsPayableSummary'];
export type AccountsReceivable = components['schemas']['AccountsReceivable'];
export type AccountsReceivableSummary = components['schemas']['AccountsReceivableSummary'];
export type ApplyNoticeUnsubscribeRequest = components['schemas']['ApplyNoticeUnsubscribeRequest'];
export type AssistantConnection = components['schemas']['AssistantConnection'];
export type AssistantConnectionList = components['schemas']['AssistantConnectionList'];
export type AssistantConnectionRemoved = components['schemas']['AssistantConnectionRemoved'];
export type AttachLoanReceipt = components['schemas']['AttachLoanReceipt'];
export type AttachPaymentReceipt = components['schemas']['AttachPaymentReceipt'];
export type AuditLogDetail = components['schemas']['AuditLogDetail'];
export type AuditLogEntry = components['schemas']['AuditLogEntry'];
export type AuditLogPage = components['schemas']['AuditLogPage'];
export type AuthError = components['schemas']['AuthError'];
export type Brand = components['schemas']['Brand'];
export type BrandPage = components['schemas']['BrandPage'];
export type BrandRemoved = components['schemas']['BrandRemoved'];
export type BrandRequest = components['schemas']['BrandRequest'];
export type BusinessConfig = components['schemas']['BusinessConfig'];
export type BusinessSetting = components['schemas']['BusinessSetting'];
export type CancelPurchaseRequest = components['schemas']['CancelPurchaseRequest'];
export type CancelSaleRequest = components['schemas']['CancelSaleRequest'];
export type CashFlowReport = components['schemas']['CashFlowReport'];
export type CashMovement = components['schemas']['CashMovement'];
export type CashRegister = components['schemas']['CashRegister'];
export type CashRegisterPage = components['schemas']['CashRegisterPage'];
export type Category = components['schemas']['Category'];
export type CategoryPage = components['schemas']['CategoryPage'];
export type CategoryRemoved = components['schemas']['CategoryRemoved'];
export type CategoryRequest = components['schemas']['CategoryRequest'];
export type ChangeMemberPasswordRequest = components['schemas']['ChangeMemberPasswordRequest'];
export type CloseShiftRequest = components['schemas']['CloseShiftRequest'];
export type ClosedShift = components['schemas']['ClosedShift'];
export type CollectionMessage = components['schemas']['CollectionMessage'];
export type CollectionMessageOpened = components['schemas']['CollectionMessageOpened'];
export type CountShiftRequest = components['schemas']['CountShiftRequest'];
export type CreateBusinessSettingRequest = components['schemas']['CreateBusinessSettingRequest'];
export type CreateCashRegisterRequest = components['schemas']['CreateCashRegisterRequest'];
export type CreateCustomerOpeningBalanceRequest = components['schemas']['CreateCustomerOpeningBalanceRequest'];
export type CreateCustomerRequest = components['schemas']['CreateCustomerRequest'];
export type CreateInvitationRequest = components['schemas']['CreateInvitationRequest'];
export type CreateOpeningBalanceRequest = components['schemas']['CreateOpeningBalanceRequest'];
export type CreateOrganizationRequest = components['schemas']['CreateOrganizationRequest'];
export type CreatePendingSaleRequest = components['schemas']['CreatePendingSaleRequest'];
export type CreatePurchaseRequest = components['schemas']['CreatePurchaseRequest'];
export type CreateSaleRequest = components['schemas']['CreateSaleRequest'];
export type CreateStoreRequest = components['schemas']['CreateStoreRequest'];
export type CreateSupplierRequest = components['schemas']['CreateSupplierRequest'];
export type CreatedOrganization = components['schemas']['CreatedOrganization'];
export type CreditWarning = components['schemas']['CreditWarning'];
export type CurrentShift = components['schemas']['CurrentShift'];
export type CurrentShiftSummary = components['schemas']['CurrentShiftSummary'];
export type Customer = components['schemas']['Customer'];
export type CustomerAccount = components['schemas']['CustomerAccount'];
export type CustomerActivityReport = components['schemas']['CustomerActivityReport'];
export type CustomerBalance = components['schemas']['CustomerBalance'];
export type CustomerCohortsReport = components['schemas']['CustomerCohortsReport'];
export type CustomerDetail = components['schemas']['CustomerDetail'];
export type CustomerOpeningBalance = components['schemas']['CustomerOpeningBalance'];
export type CustomerOpeningBalancePaymentRequest = components['schemas']['CustomerOpeningBalancePaymentRequest'];
export type CustomerOpeningBalanceRemoved = components['schemas']['CustomerOpeningBalanceRemoved'];
export type CustomerPage = components['schemas']['CustomerPage'];
export type CustomerPaymentAllocation = components['schemas']['CustomerPaymentAllocation'];
export type CustomerPurchase = components['schemas']['CustomerPurchase'];
export type CustomerPurchasePage = components['schemas']['CustomerPurchasePage'];
export type CustomerReceivable = components['schemas']['CustomerReceivable'];
export type CustomerRemoved = components['schemas']['CustomerRemoved'];
export type CustomerRetentionReport = components['schemas']['CustomerRetentionReport'];
export type CustomerSegmentsReport = components['schemas']['CustomerSegmentsReport'];
export type CustomerStatistics = components['schemas']['CustomerStatistics'];
export type CustomerSummaryReport = components['schemas']['CustomerSummaryReport'];
export type DashboardCashStatus = components['schemas']['DashboardCashStatus'];
export type DashboardDayIndicators = components['schemas']['DashboardDayIndicators'];
export type DashboardKpis = components['schemas']['DashboardKpis'];
export type DashboardSalesByPeriod = components['schemas']['DashboardSalesByPeriod'];
export type DashboardStockAlerts = components['schemas']['DashboardStockAlerts'];
export type DashboardTopProducts = components['schemas']['DashboardTopProducts'];
export type DeletedStockMovement = components['schemas']['DeletedStockMovement'];
export type EmailConfirmation = components['schemas']['EmailConfirmation'];
export type EmailEvent = components['schemas']['EmailEvent'];
export type Expense = components['schemas']['Expense'];
export type ExpenseCategory = components['schemas']['ExpenseCategory'];
export type ExpenseCategoryPage = components['schemas']['ExpenseCategoryPage'];
export type ExpenseCategoryRemoved = components['schemas']['ExpenseCategoryRemoved'];
export type ExpenseCategoryRequest = components['schemas']['ExpenseCategoryRequest'];
export type ExpensePage = components['schemas']['ExpensePage'];
export type ExpenseRemoved = components['schemas']['ExpenseRemoved'];
export type ForceCloseShiftRequest = components['schemas']['ForceCloseShiftRequest'];
export type Health = components['schemas']['Health'];
export type ImageUpload = components['schemas']['ImageUpload'];
export type InvalidField = components['schemas']['InvalidField'];
export type InventoryRotationReport = components['schemas']['InventoryRotationReport'];
export type InventoryValuationReport = components['schemas']['InventoryValuationReport'];
export type Invitation = components['schemas']['Invitation'];
export type InvitationList = components['schemas']['InvitationList'];
export type InvitationPreview = components['schemas']['InvitationPreview'];
export type LenderSuggestions = components['schemas']['LenderSuggestions'];
export type Loan = components['schemas']['Loan'];
export type LoanDetail = components['schemas']['LoanDetail'];
export type LoanDiscount = components['schemas']['LoanDiscount'];
export type LoanDiscountResult = components['schemas']['LoanDiscountResult'];
export type LoanList = components['schemas']['LoanList'];
export type LoanPayment = components['schemas']['LoanPayment'];
export type LoanPaymentRemoved = components['schemas']['LoanPaymentRemoved'];
export type LoanPaymentResult = components['schemas']['LoanPaymentResult'];
export type LoanPlanRequest = components['schemas']['LoanPlanRequest'];
export type LoanReceipts = components['schemas']['LoanReceipts'];
export type LoanRemoved = components['schemas']['LoanRemoved'];
export type LoansSummary = components['schemas']['LoansSummary'];
export type Me = components['schemas']['Me'];
export type MeAccess = components['schemas']['MeAccess'];
export type Member = components['schemas']['Member'];
export type MemberPage = components['schemas']['MemberPage'];
export type NoticePreferences = components['schemas']['NoticePreferences'];
export type NoticeUnsubscribe = components['schemas']['NoticeUnsubscribe'];
export type OpenShiftRequest = components['schemas']['OpenShiftRequest'];
export type OpeningBalanceRemoved = components['schemas']['OpeningBalanceRemoved'];
export type PageInfo = components['schemas']['PageInfo'];
export type PaymentAllocation = components['schemas']['PaymentAllocation'];
export type PaymentAllocationLine = components['schemas']['PaymentAllocationLine'];
export type PaymentMethod = components['schemas']['PaymentMethod'];
export type PaymentMethodPage = components['schemas']['PaymentMethodPage'];
export type PaymentMethodRemoved = components['schemas']['PaymentMethodRemoved'];
export type PaymentMethodRequest = components['schemas']['PaymentMethodRequest'];
export type PaymentPlan = components['schemas']['PaymentPlan'];
export type PaymentPlanInstallment = components['schemas']['PaymentPlanInstallment'];
export type PaymentReceipt = components['schemas']['PaymentReceipt'];
export type PaymentReceiptUpload = components['schemas']['PaymentReceiptUpload'];
export type PaymentReceipts = components['schemas']['PaymentReceipts'];
export type PendingSale = components['schemas']['PendingSale'];
export type PendingSaleCount = components['schemas']['PendingSaleCount'];
export type PendingSalePage = components['schemas']['PendingSalePage'];
export type Problem = components['schemas']['Problem'];
export type Product = components['schemas']['Product'];
export type ProductDetail = components['schemas']['ProductDetail'];
export type ProductPage = components['schemas']['ProductPage'];
export type ProductRequest = components['schemas']['ProductRequest'];
export type ProfitLossReport = components['schemas']['ProfitLossReport'];
export type ProfitabilityReport = components['schemas']['ProfitabilityReport'];
export type Purchase = components['schemas']['Purchase'];
export type PurchaseBelowCostProduct = components['schemas']['PurchaseBelowCostProduct'];
export type PurchaseItem = components['schemas']['PurchaseItem'];
export type PurchasePage = components['schemas']['PurchasePage'];
export type PurchaseSummary = components['schemas']['PurchaseSummary'];
export type PurchaseSupplier = components['schemas']['PurchaseSupplier'];
export type PurchaseSupplierDetail = components['schemas']['PurchaseSupplierDetail'];
export type Ready = components['schemas']['Ready'];
export type ReceivableWriteOff = components['schemas']['ReceivableWriteOff'];
export type ReceivePurchaseRequest = components['schemas']['ReceivePurchaseRequest'];
export type ReceivedPurchase = components['schemas']['ReceivedPurchase'];
export type RecordExpenseRequest = components['schemas']['RecordExpenseRequest'];
export type RecordLoanDiscountRequest = components['schemas']['RecordLoanDiscountRequest'];
export type RecordLoanPaymentRequest = components['schemas']['RecordLoanPaymentRequest'];
export type RecordLoanPrepaymentRequest = components['schemas']['RecordLoanPrepaymentRequest'];
export type RecordLoanRequest = components['schemas']['RecordLoanRequest'];
export type RecordSplitSupplierPaymentRequest = components['schemas']['RecordSplitSupplierPaymentRequest'];
export type RecordSupplierDiscountRequest = components['schemas']['RecordSupplierDiscountRequest'];
export type RecordSupplierPaymentRequest = components['schemas']['RecordSupplierPaymentRequest'];
export type RecordedStockMovements = components['schemas']['RecordedStockMovements'];
export type ReportExport = components['schemas']['ReportExport'];
export type ReportExportRequest = components['schemas']['ReportExportRequest'];
export type Sale = components['schemas']['Sale'];
export type SalePage = components['schemas']['SalePage'];
export type SalePaymentRequest = components['schemas']['SalePaymentRequest'];
export type SaleSummary = components['schemas']['SaleSummary'];
export type SalesByCategoryReport = components['schemas']['SalesByCategoryReport'];
export type SalesByPaymentMethodReport = components['schemas']['SalesByPaymentMethodReport'];
export type SalesByProductReport = components['schemas']['SalesByProductReport'];
export type SalesBySellerReport = components['schemas']['SalesBySellerReport'];
export type SalesReport = components['schemas']['SalesReport'];
export type Seller = components['schemas']['Seller'];
export type SellerPage = components['schemas']['SellerPage'];
export type SellerRemoved = components['schemas']['SellerRemoved'];
export type SellerRequest = components['schemas']['SellerRequest'];
export type SetPaymentPlanRequest = components['schemas']['SetPaymentPlanRequest'];
export type Shift = components['schemas']['Shift'];
export type ShiftCloseResult = components['schemas']['ShiftCloseResult'];
export type ShiftHistoryItem = components['schemas']['ShiftHistoryItem'];
export type ShiftMovementRequest = components['schemas']['ShiftMovementRequest'];
export type ShiftOption = components['schemas']['ShiftOption'];
export type ShiftOptionList = components['schemas']['ShiftOptionList'];
export type ShiftPage = components['schemas']['ShiftPage'];
export type ShiftReport = components['schemas']['ShiftReport'];
export type ShiftSummary = components['schemas']['ShiftSummary'];
export type SignInRequest = components['schemas']['SignInRequest'];
export type SignInResponse = components['schemas']['SignInResponse'];
export type SignOutResponse = components['schemas']['SignOutResponse'];
export type SplitCustomerPayment = components['schemas']['SplitCustomerPayment'];
export type SplitCustomerPaymentRequest = components['schemas']['SplitCustomerPaymentRequest'];
export type SplitSupplierPayment = components['schemas']['SplitSupplierPayment'];
export type StockAdjustmentRequest = components['schemas']['StockAdjustmentRequest'];
export type StockEntryRequest = components['schemas']['StockEntryRequest'];
export type StockExitRequest = components['schemas']['StockExitRequest'];
export type StockMovement = components['schemas']['StockMovement'];
export type StockMovementDetail = components['schemas']['StockMovementDetail'];
export type StockMovementPage = components['schemas']['StockMovementPage'];
export type StockMovementsReport = components['schemas']['StockMovementsReport'];
export type StockShortage = components['schemas']['StockShortage'];
export type StockStatusProduct = components['schemas']['StockStatusProduct'];
export type StockStatusReport = components['schemas']['StockStatusReport'];
export type Store = components['schemas']['Store'];
export type StoreDetail = components['schemas']['StoreDetail'];
export type StorePage = components['schemas']['StorePage'];
export type StoreRemoved = components['schemas']['StoreRemoved'];
export type Supplier = components['schemas']['Supplier'];
export type SupplierAccount = components['schemas']['SupplierAccount'];
export type SupplierBalance = components['schemas']['SupplierBalance'];
export type SupplierBalancePage = components['schemas']['SupplierBalancePage'];
export type SupplierDebtLine = components['schemas']['SupplierDebtLine'];
export type SupplierDiscount = components['schemas']['SupplierDiscount'];
export type SupplierDiscountLine = components['schemas']['SupplierDiscountLine'];
export type SupplierDiscountResult = components['schemas']['SupplierDiscountResult'];
export type SupplierOtherLine = components['schemas']['SupplierOtherLine'];
export type SupplierPage = components['schemas']['SupplierPage'];
export type SupplierPayment = components['schemas']['SupplierPayment'];
export type SupplierPaymentLine = components['schemas']['SupplierPaymentLine'];
export type SupplierPaymentResult = components['schemas']['SupplierPaymentResult'];
export type SupplierPurchase = components['schemas']['SupplierPurchase'];
export type SupplierPurchasePage = components['schemas']['SupplierPurchasePage'];
export type SupplierRemoved = components['schemas']['SupplierRemoved'];
export type SupplierStatistics = components['schemas']['SupplierStatistics'];
export type TopCustomersReport = components['schemas']['TopCustomersReport'];
export type Unavailable = components['schemas']['Unavailable'];
export type UnclosedShiftList = components['schemas']['UnclosedShiftList'];
export type UndoLoanAdjustmentRequest = components['schemas']['UndoLoanAdjustmentRequest'];
export type UnitMeasure = components['schemas']['UnitMeasure'];
export type UnitMeasurePage = components['schemas']['UnitMeasurePage'];
export type UnitMeasureRemoved = components['schemas']['UnitMeasureRemoved'];
export type UnitMeasureRequest = components['schemas']['UnitMeasureRequest'];
export type UpdateBrandRequest = components['schemas']['UpdateBrandRequest'];
export type UpdateBusinessSettingRequest = components['schemas']['UpdateBusinessSettingRequest'];
export type UpdateCashRegisterRequest = components['schemas']['UpdateCashRegisterRequest'];
export type UpdateCategoryRequest = components['schemas']['UpdateCategoryRequest'];
export type UpdateCustomerOpeningBalancePaymentRequest = components['schemas']['UpdateCustomerOpeningBalancePaymentRequest'];
export type UpdateCustomerOpeningBalanceRequest = components['schemas']['UpdateCustomerOpeningBalanceRequest'];
export type UpdateCustomerRequest = components['schemas']['UpdateCustomerRequest'];
export type UpdateExpenseCategoryRequest = components['schemas']['UpdateExpenseCategoryRequest'];
export type UpdateExpenseRequest = components['schemas']['UpdateExpenseRequest'];
export type UpdateLoanPaymentRequest = components['schemas']['UpdateLoanPaymentRequest'];
export type UpdateLoanRequest = components['schemas']['UpdateLoanRequest'];
export type UpdateMemberRequest = components['schemas']['UpdateMemberRequest'];
export type UpdateNoticePreferencesRequest = components['schemas']['UpdateNoticePreferencesRequest'];
export type UpdateOpeningBalanceRequest = components['schemas']['UpdateOpeningBalanceRequest'];
export type UpdatePaymentMethodRequest = components['schemas']['UpdatePaymentMethodRequest'];
export type UpdateProductRequest = components['schemas']['UpdateProductRequest'];
export type UpdateSalePaymentRequest = components['schemas']['UpdateSalePaymentRequest'];
export type UpdateSellerRequest = components['schemas']['UpdateSellerRequest'];
export type UpdateStoreRequest = components['schemas']['UpdateStoreRequest'];
export type UpdateSupplierDiscountRequest = components['schemas']['UpdateSupplierDiscountRequest'];
export type UpdateSupplierPaymentRequest = components['schemas']['UpdateSupplierPaymentRequest'];
export type UpdateSupplierRequest = components['schemas']['UpdateSupplierRequest'];
export type UpdateUnitMeasureRequest = components['schemas']['UpdateUnitMeasureRequest'];
export type WriteOffRequest = components['schemas']['WriteOffRequest'];
export type WrittenOffReceivable = components['schemas']['WrittenOffReceivable'];
export type WrittenOffReceivables = components['schemas']['WrittenOffReceivables'];
export type WrittenOffSummary = components['schemas']['WrittenOffSummary'];
