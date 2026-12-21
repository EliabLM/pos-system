import type { ProductRequest } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { SelectField, type SelectOption } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { announce } from '@/features/expenses/notice';
import { typedAmount } from '@/features/expenses/format';
import { BelowCostFormWarning, lossWhenTyped } from './below-cost-form';
import { MarginSummary } from './margin-summary';
import { PhotoField } from './photo-field';
import {
  checkProduct,
  EMPTY_PRODUCT,
  moneyValue,
  NAME_EXAMPLES,
  type ProductErrors,
  type ProductField,
  type ProductValues,
} from './product-form';
import {
  isSaveUnknown,
  PhotoNotUploaded,
  saysNothingOfEarlierSave,
  useCreateProduct,
  useProductFormCatalogs,
} from './use-create-product';

export function NewProductScreen() {
  return (
    <OwnerOnly>
      <NewProductForm />
    </OwnerOnly>
  );
}

function duplicateOf(error: Error | null): ProductErrors {
  if (!error || isSaveUnknown(error)) return {};
  if (error.message.includes('código de barras')) return { barcode: error.message };
  return error.message.includes('SKU') ? { sku: error.message } : {};
}

function NewProductForm() {
  const colors = useColors();
  const scroll = useRef<ScrollViewInstance>(null);
  const catalogs = useProductFormCatalogs();
  const create = useCreateProduct();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [values, setValues] = useState<ProductValues>(EMPTY_PRODUCT);
  const [photo, setPhoto] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [unanswered, setUnanswered] = useState<ProductRequest[]>([]);
  const [doubted, setDoubted] = useState(false);

  const businessType = catalogs.businessType.data;
  const unknown = unanswered.length > 0;
  useLeaveWarning(unknown && !create.data);
  const collides = unanswered.every((sent) =>
    (['sku', 'barcode'] as const).some((code) => sent[code] && sent[code] === values[code].trim()),
  );

  useEffect(() => {
    if (!create.data) return;
    if (from !== 'purchase') return router.replace({ pathname: '/products/[id]', params: { id: create.data.id } });
    announce('Producto creado. Ya está disponible en el buscador.');
    router.back();
  }, [create.data, from]);

  const checked = businessType === undefined ? null : checkProduct(values, businessType);
  const duplicate = duplicateOf(create.error);
  const errors: ProductErrors = { ...(submitted ? checked?.errors : {}), ...duplicate };
  const invalid = Object.keys(errors).length > 0;

  function edit(change: () => void) {
    if (create.isPending) return;
    create.reset();
    change();
  }
  const set = (field: ProductField) => (value: string) =>
    edit(() => setValues((current) => ({ ...current, [field]: value })));
  const formatMoney = (field: 'costPrice' | 'salePrice') => () => {
    const value = moneyValue(values[field]);
    if (value !== null) setValues((current) => ({ ...current, [field]: typedAmount.format(value) }));
  };

  function save() {
    setSubmitted(true);
    if (!checked?.body) return scroll.current?.scrollTo({ y: 0 });
    const { body } = checked;
    create.mutate(
      { photo, body },
      {
        onSuccess: () => setUnanswered([]),
        onError: (error) => {
          if (isSaveUnknown(error)) {
            setUnanswered((sent) => [...sent, body]);
            setDoubted(true);
          } else if (!saysNothingOfEarlierSave(error)) setUnanswered([]);
          scroll.current?.scrollTo({ y: 0 });
        },
      },
    );
  }

  const options = (items: { id: string; name: string }[] | undefined): SelectOption[] =>
    (items ?? []).map((item) => ({ value: item.id, label: item.name }));
  const units = (catalogs.units.data ?? []).map((unit) => ({
    value: unit.id,
    label: `${unit.name} (${unit.abbreviation})`,
  }));
  const loadError = Object.values(catalogs).find((query) => query.error && query.data === undefined);

  const failure =
    create.error && !Object.keys(duplicate).length
      ? failureOf(create.error instanceof PhotoNotUploaded ? create.error.reason : create.error)
      : null;

  const input = (field: ProductField, label: string, props: TextInputProps & { required?: boolean; note?: string } = {}) => {
    const { required, note, ...rest } = props;
    const money = field === 'costPrice' || field === 'salePrice';
    const error = errors[field];
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>
          {label}
          {required && <Text style={{ color: colors.destructive }}> *</Text>}
        </Text>
        <View
          style={[
            styles.box,
            { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card },
          ]}>
          {money && values[field] !== '' && <Text style={[styles.input, { color: colors.text }]}>$ </Text>}
          <TextInput
            accessibilityLabel={label}
            editable={!create.isPending}
            value={values[field]}
            onChangeText={set(field)}
            placeholderTextColor={colors.textMuted}
            style={[styles.input, styles.grow, { color: colors.text }]}
            {...rest}
          />
        </View>
        {error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>}
        {note && <Text style={[styles.hint, { color: colors.textMuted }]}>{note}</Text>}
      </View>
    );
  };

  const select = (field: ProductField, label: string, placeholder: string, list: SelectOption[]) => (
    <View style={styles.field}>
      <SelectField
        label={label}
        required
        placeholder={placeholder}
        options={list}
        value={values[field]}
        disabled={create.isPending}
        invalid={!!errors[field]}
        onChange={set(field)}
      />
      {errors[field] && <Text style={[styles.hint, { color: colors.destructive }]}>{errors[field]}</Text>}
    </View>
  );

  const section = (title: string) => (
    <Text accessibilityRole="header" style={[styles.section, { color: colors.textMuted }]}>
      {title}
    </Text>
  );

  const cost = moneyValue(values.costPrice);
  const sale = moneyValue(values.salePrice);
  const loss = lossWhenTyped(cost, sale);
  const money = { keyboardType: 'decimal-pad', placeholder: '$ 0', required: true } as const;
  const stock = { keyboardType: 'number-pad', placeholder: '0', required: true } as const;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {failure && (
            <Text
              accessibilityRole="alert"
              style={[styles.banner, { borderColor: colors.destructive, color: colors.destructive }]}>
              {`No se pudo crear el producto. ${failure}. Lo que escribiste sigue aquí.`}
            </Text>
          )}
          {unknown && (
            <Text style={{ color: colors.textMuted }}>
              {collides
                ? 'No sabemos si se guardó. Reintenta: si ya quedó, te avisaremos que el código existe.'
                : 'No sabemos si se guardó. Revisa en Productos antes de reintentar: sin SKU ni código de barras podría quedar repetido.'}
            </Text>
          )}
          {doubted && Object.keys(duplicate).length > 0 && (
            <Text style={{ color: colors.textMuted }}>
              Puede que el intento anterior sí se haya guardado: revísalo en Productos.
            </Text>
          )}
          {invalid && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              Revisa los campos marcados.
            </Text>
          )}
          {loadError?.error && (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(loadError.error)}
              </Text>
              <Button title="Reintentar" variant="outline" onPress={() => void loadError.refetch()} />
            </>
          )}

          {section('Información básica')}
          <PhotoField
            photo={photo}
            disabled={create.isPending}
            onChange={(uri) => edit(() => setPhoto(uri))}
            onPreparing={setPreparing}
          />
          {input('name', 'Nombre del producto', {
            required: true,
            placeholder: businessType ? NAME_EXAMPLES[businessType] : 'Nombre del producto',
          })}
          {select('categoryId', 'Categoría', 'Selecciona una categoría', options(catalogs.categories.data))}
          {select('brandId', 'Marca', 'Selecciona una marca', options(catalogs.brands.data))}
          {select('unitMeasureId', 'Unidad de medida', 'Selecciona unidad de medida', units)}
          {input('barcode', 'Código de barras', { placeholder: 'Código de barras', autoCapitalize: 'none', note: 'Opcional.' })}
          {input('sku', 'SKU', { placeholder: 'SKU', autoCapitalize: 'characters', note: 'Opcional.' })}
          {input('description', 'Descripción', {
            placeholder: 'Descripción detallada del producto',
            multiline: true,
            note: 'Opcional.',
          })}

          {section('Precios')}
          <View style={styles.pair}>
            <View style={styles.grow}>{input('costPrice', 'Costo promedio', { ...money, onBlur: formatMoney('costPrice') })}</View>
            <View style={styles.grow}>{input('salePrice', 'Precio de venta', { ...money, onBlur: formatMoney('salePrice') })}</View>
          </View>
          {cost !== null && sale !== null && <MarginSummary cost={cost} sale={sale} />}
          {loss !== null && <BelowCostFormWarning loss={loss} />}

          {section('Inventario')}
          <View style={styles.pair}>
            <View style={styles.grow}>{input('currentStock', 'Stock actual', stock)}</View>
            <View style={styles.grow}>{input('minStock', 'Stock mínimo', stock)}</View>
          </View>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            El stock actual se cuenta una sola vez, al crear. Después se cambia con Entrada, Salida o Ajuste.
          </Text>

          {businessType === 'liquor_store' && (
            <>
              {section('Bebida alcohólica')}
              {input('alcoholGrade', 'Grado alcohólico (%)', {
                required: true,
                keyboardType: 'decimal-pad',
                placeholder: 'Ej: 40',
              })}
              {input('volume', 'Volumen (ml)', { required: true, keyboardType: 'number-pad', placeholder: 'Ej: 750' })}
            </>
          )}
          {businessType === 'shoe_store' && (
            <>
              {section('Calzado')}
              {input('size', 'Talla', { placeholder: 'Ej: 42, 9.5, M', note: 'Opcional.' })}
              {input('color', 'Color', { placeholder: 'Ej: Negro, Blanco, Rojo', note: 'Opcional.' })}
              {input('model', 'Modelo', { placeholder: 'Ej: Air Max 90, Superstar', note: 'Opcional.' })}
            </>
          )}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>
            <Button
              title={create.isPending ? 'Guardando...' : unknown ? 'Reintentar' : 'Crear producto'}
              loading={create.isPending}
              disabled={preparing || checked === null}
              onPress={save}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  section: { fontSize: 13, fontWeight: '600', marginTop: 4 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  box: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12 },
  input: { fontSize: 16 },
  grow: { flex: 1, minWidth: 0 },
  pair: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  hint: { fontSize: 13 },
  banner: { borderWidth: 1, borderRadius: radius.control, padding: 12, fontSize: 14, overflow: 'hidden' },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
