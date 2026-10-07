import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';

import { SupplierForm } from '@/components/forms/supplier-form';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page';

export default function NewSupplierPage(): React.ReactNode {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Novo fornecedor"
        description="Cadastre os dados comerciais, fiscais e de contato disponíveis."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/fornecedores">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      <SupplierForm />
    </div>
  );
}
