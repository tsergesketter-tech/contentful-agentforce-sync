import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfigAppSDK } from '@contentful/app-sdk';
import { useSDK } from '@contentful/react-apps-toolkit';
import { Box, Flex, Form, FormControl, Heading, Note, Paragraph, TextInput } from '@contentful/f36-components';

// Read by ../../functions/lib/sfAuth.ts (readSfParams); keep the ids in lockstep with it.
export interface AppInstallationParameters {
  SF_INSTANCE_URL?: string;
  SF_CLIENT_ID?: string;
  SF_CLIENT_SECRET?: string;
  D360_INGEST_SOURCE_NAME?: string;
  D360_DATASPACE?: string;
  // Set on save: the environment (alias if opened through one) allowed to write to the org.
  SYNC_ENVIRONMENT?: string;
}

const DEFAULTS: AppInstallationParameters = { D360_INGEST_SOURCE_NAME: 'Contentful', D360_DATASPACE: 'default' };
const SECRET_HELP = "Secret — can't be displayed once saved. Leave blank to keep the saved value.";

const ConfigScreen = () => {
  const [parameters, setParameters] = useState<AppInstallationParameters>(DEFAULTS);
  const sdk = useSDK<ConfigAppSDK>();
  const savedInstanceUrl = useRef<string | undefined>(undefined);
  const thisEnvironment = sdk.ids.environmentAlias ?? sdk.ids.environment;

  const onConfigure = useCallback(async () => {
    // Blank secrets keep the saved ones, so pointing the app at another org with blank fields
    // would keep the old org's client id and fail with invalid_client_id. Require both.
    const norm = (u?: string) => (u ?? '').trim().replace(/\/+$/, '').toLowerCase();
    const orgChanged = savedInstanceUrl.current !== undefined && norm(savedInstanceUrl.current) !== norm(parameters.SF_INSTANCE_URL);
    const firstInstall = savedInstanceUrl.current === undefined;
    // A cloned environment arrives with the original's installation; binding it is deliberate.
    const rebinding = !!parameters.SYNC_ENVIRONMENT && parameters.SYNC_ENVIRONMENT !== thisEnvironment;
    if ((orgChanged || firstInstall || rebinding) && (!parameters.SF_CLIENT_ID || !parameters.SF_CLIENT_SECRET)) {
      sdk.notifier.error(
        orgChanged
          ? 'The Salesforce instance URL changed: enter that org\'s client ID and client secret too.'
          : rebinding
            ? `This installation was configured in "${parameters.SYNC_ENVIRONMENT}". To sync "${thisEnvironment}" too, enter the client ID and secret of the org it should write to (ideally a sandbox).`
            : 'Enter the External Client App client ID and client secret.'
      );
      return false;
    }
    const currentState = await sdk.app.getCurrentState();
    // Secret params never come back from getParameters(); drop blanks so untouched secrets survive.
    const toSubmit = Object.fromEntries(Object.entries(parameters).filter(([, v]) => v !== '' && v !== undefined));
    toSubmit.SYNC_ENVIRONMENT = thisEnvironment;
    return { parameters: toSubmit, targetState: currentState };
  }, [parameters, sdk, thisEnvironment]);

  useEffect(() => {
    sdk.app.onConfigure(() => onConfigure());
  }, [sdk, onConfigure]);

  useEffect(() => {
    (async () => {
      const current = await sdk.app.getParameters<AppInstallationParameters>();
      if (current) {
        savedInstanceUrl.current = current.SF_INSTANCE_URL ?? '';
        // Secret params come back masked; start them blank so a save keeps them unless retyped.
        setParameters({ ...DEFAULTS, ...current, SF_CLIENT_ID: '', SF_CLIENT_SECRET: '' });
      }
      sdk.app.setReady();
    })();
  }, [sdk]);

  const set = (id: keyof AppInstallationParameters) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setParameters((p) => ({ ...p, [id]: e.target.value }));

  return (
    <Box padding="spacingXl" style={{ maxWidth: 640, margin: '0 auto' }}>
      <Heading>Agentforce &amp; Knowledge Sync — Configuration</Heading>
      <Paragraph>
        Salesforce connection used when a linked content type is published, unpublished or deleted: content goes to Data 360 (a search index
        and retriever that ground Agentforce) and/or Salesforce Knowledge (articles for service reps).
      </Paragraph>
      <Form>
        <Heading as="h3">Salesforce org</Heading>
        <FormControl isRequired>
          <FormControl.Label>Salesforce instance URL</FormControl.Label>
          <TextInput value={parameters.SF_INSTANCE_URL ?? ''} onChange={set('SF_INSTANCE_URL')} placeholder="https://YOUR_DOMAIN.my.salesforce.com" />
          <FormControl.HelpText>My Domain URL. Its host and the Data 360 tenant host must be in the manifest's allowNetworks.</FormControl.HelpText>
        </FormControl>
        <FormControl isRequired>
          <FormControl.Label>External Client App client ID</FormControl.Label>
          <TextInput type="password" value={parameters.SF_CLIENT_ID ?? ''} onChange={set('SF_CLIENT_ID')} />
          <FormControl.HelpText>{SECRET_HELP}</FormControl.HelpText>
        </FormControl>
        <FormControl isRequired>
          <FormControl.Label>External Client App client secret</FormControl.Label>
          <TextInput type="password" value={parameters.SF_CLIENT_SECRET ?? ''} onChange={set('SF_CLIENT_SECRET')} />
          <FormControl.HelpText>
            {SECRET_HELP} Client-credentials flow with Data 360 scopes; the run-as user needs Knowledge User and the Contentful_Knowledge_Sync
            permission set.
          </FormControl.HelpText>
        </FormControl>
        <Heading as="h3">Data 360</Heading>
        <FormControl isRequired>
          <FormControl.Label>Ingestion API connector name</FormControl.Label>
          <TextInput value={parameters.D360_INGEST_SOURCE_NAME ?? ''} onChange={set('D360_INGEST_SOURCE_NAME')} />
          <FormControl.HelpText>Connector label; Provision creates it if missing.</FormControl.HelpText>
        </FormControl>
        <FormControl>
          <FormControl.Label>Data space</FormControl.Label>
          <TextInput value={parameters.D360_DATASPACE ?? ''} onChange={set('D360_DATASPACE')} />
        </FormControl>
      </Form>
      <Heading as="h3">Environment</Heading>
      <Paragraph>
        Syncs from <b>{thisEnvironment}</b>. Salesforce records are keyed by entry id, and a cloned environment keeps both the entry ids and
        this installation, so an installation only writes from the environment it was saved in. Saving it in a cloned environment lets that
        environment sync too: point it at a sandbox org, or it overwrites the same articles and rows.
        {parameters.SYNC_ENVIRONMENT && parameters.SYNC_ENVIRONMENT !== thisEnvironment && (
          <>
            {' '}
            <b>Currently bound to {parameters.SYNC_ENVIRONMENT}.</b>
          </>
        )}
      </Paragraph>
      <Flex marginTop="spacingM">
        <Note variant="primary">Save with the button in the top bar.</Note>
      </Flex>
    </Box>
  );
};

export default ConfigScreen;
