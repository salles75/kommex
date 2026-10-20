import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { Suspense } from 'react';

import { NewProductForm } from './new-product-form';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';

export default function NewProductPage(): React.ReactNode {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Novo produto"
        description="Complete o catálogo, preços, estoque, fiscal e logística."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/produtos">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<LoadingState label="Carregando cadastro..." />}>
        <NewProductForm />
      </Suspense>
    </div>
  );
}
