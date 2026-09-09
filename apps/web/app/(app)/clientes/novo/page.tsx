import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

import { CustomerForm } from '@/components/forms/customer-form';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page';

export default function NewCustomerPage(): React.ReactNode {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Novo cliente"
        description="Cadastre os dados comerciais e fiscais disponíveis."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/clientes">
              <ArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      <CustomerForm />
    </div>
  );
}
