import { useState } from "react";
import { useTabStore } from "../../../store/tabStore";
import EmptyResults from "./EmptyResults";
import styles from "./QueryTab.module.css";
import ResultsTable from "./Table/ResultsTable";
import TableToolbar from "./Toolbar/TableToolbar";

const QueryTab = ({ tabId }: { tabId: string }): React.JSX.Element => {
  const [searchText, setSearchText] = useState("");
  const [matches, setMatches] = useState<{
    shown: number;
    total: number;
  } | null>(null);
  const error = useTabStore((state) => state.getTab(tabId)?.error);
  const isCancelled = useTabStore((state) => state.getTab(tabId)?.isCancelled);
  const isLoading = useTabStore((state) => state.getTab(tabId)?.isLoading);
  const schema = useTabStore((state) => state.getTab(tabId)?.schema);

  return (
    <>
      {error ? (
        <div className={styles.errorMessage}>{error}</div>
      ) : isCancelled ? (
        <div className={styles.errorMessage}>Query was cancelled</div>
      ) : isLoading && !schema?.length ? (
        <EmptyResults isRunning />
      ) : (
        <>
          {schema && schema.length > 0 && (
            <TableToolbar
              searchText={searchText}
              setSearchText={setSearchText}
              matches={matches}
              tabId={tabId}
              schema={schema}
            />
          )}
          <ResultsTable
            searchText={searchText}
            tabId={tabId}
            onSearched={setMatches}
          />
        </>
      )}
    </>
  );
};

export default QueryTab;
