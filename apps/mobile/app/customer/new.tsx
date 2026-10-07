import { createCustomerRequestSchema, type CreateCustomerRequest } from '@kommex/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { getErrorMessage } from '@/api/client';
import { submitCustomer } from '@/api/resources';
import { useAuth } from '@/auth';
import { Button, FormScreen, TextField } from '@/components/ui';
import { useAppTheme } from '@/theme';

type Field = keyof CreateCustomerRequest;
type Errors = Partial<Record<Field, string | undefined>>;

export default function NewCustomerScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [document, setDocument] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!session) return;
    const candidate = {
      name: name.trim(),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(document.trim() ? { document: document.trim() } : {}),
    };
    const parsed = createCustomerRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      const fields = parsed.error.flatten().fieldErrors;
      setErrors({
        name: fields.name?.[0],
        email: fields.email?.[0],
        phone: fields.phone?.[0],
        document: fields.document?.[0],
      });
      return;
    }
    setErrors({});
    setRequestError(null);
    setSubmitting(true);
    try {
      await submitCustomer(parsed.data);
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      Alert.alert('Cliente criado', 'O cliente foi cadastrado com sucesso.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (error) {
      setRequestError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormScreen>
      <TextField label="Nome" value={name} onChangeText={setName} error={errors.name} autoFocus />
      <TextField
        label="E-mail"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        error={errors.email}
      />
      <TextField
        label="Telefone"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        error={errors.phone}
      />
      <TextField
        label="CPF/CNPJ"
        value={document}
        onChangeText={setDocument}
        autoCapitalize="characters"
        error={errors.document}
      />
      {requestError ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {requestError}
        </Text>
      ) : null}
      <Button title="Salvar cliente" onPress={() => void submit()} loading={submitting} />
      <Button
        title="Cancelar"
        variant="secondary"
        onPress={() => router.back()}
        disabled={submitting}
      />
    </FormScreen>
  );
}
